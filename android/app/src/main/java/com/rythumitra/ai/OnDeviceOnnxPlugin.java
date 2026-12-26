package com.rythumitra.ai;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Base64;
import android.util.Log;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.FloatBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtSession;

@CapacitorPlugin(name = "OnDeviceOnnx")
public class OnDeviceOnnxPlugin extends Plugin {
    private static final String TAG = "OnDeviceOnnx";
    private static final int INPUT_SIZE = 224;
    private static final float[] MEAN = {0.485f, 0.456f, 0.406f};
    private static final float[] STD = {0.229f, 0.224f, 0.225f};
    private static final float SOFTMAX_TEMP = 1.2f;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Object modelLock = new Object();

    private OrtEnvironment ortEnv;
    private OrtSession cropSession;
    private OrtSession diseaseSession;
    private List<String> cropClasses = new ArrayList<>();
    private List<String> diseaseClasses = new ArrayList<>();
    private String modelVersion = "unloaded";
    private double loadTimeMs = 0.0;
    private boolean modelsReady = false;
    private String initErrorTe = "";

    private TextToSpeech tts;
    private volatile boolean ttsReady = false;
    private volatile boolean teluguTtsSupported = false;

    @Override
    public void load() {
        executor.execute(this::ensureModelsLoaded);
        initTts();
    }

    private void initTts() {
        try {
            tts = new TextToSpeech(getContext(), status -> {
                if (status == TextToSpeech.SUCCESS && tts != null) {
                    Locale te = new Locale("te", "IN");
                    int res = tts.setLanguage(te);
                    teluguTtsSupported = (res != TextToSpeech.LANG_MISSING_DATA && res != TextToSpeech.LANG_NOT_SUPPORTED);
                    ttsReady = true;
                    tts.setSpeechRate(0.95f);
                    tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                        @Override
                        public void onStart(String utteranceId) {
                            JSObject ev = new JSObject();
                            ev.put("type", "start");
                            ev.put("utteranceId", utteranceId);
                            notifyListeners("ttsEvent", ev);
                        }

                        @Override
                        public void onRangeStart(String utteranceId, int start, int end, int frame) {
                            JSObject ev = new JSObject();
                            ev.put("type", "range");
                            ev.put("utteranceId", utteranceId);
                            ev.put("start", start);
                            ev.put("end", end);
                            notifyListeners("ttsEvent", ev);
                        }

                        @Override
                        public void onDone(String utteranceId) {
                            JSObject ev = new JSObject();
                            ev.put("type", "done");
                            ev.put("utteranceId", utteranceId);
                            notifyListeners("ttsEvent", ev);
                        }

                        @Override
                        public void onError(String utteranceId) {
                            JSObject ev = new JSObject();
                            ev.put("type", "error");
                            ev.put("utteranceId", utteranceId);
                            notifyListeners("ttsEvent", ev);
                        }
                    });
                    Log.i(TAG, "Android TTS initialized | teluguSupported=" + teluguTtsSupported);
                } else {
                    ttsReady = false;
                    teluguTtsSupported = false;
                }
            });
        } catch (Exception e) {
            Log.w(TAG, "TTS init failed", e);
            ttsReady = false;
        }
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Exception ignored) {}
            tts = null;
        }
        synchronized (modelLock) {
            try {
                if (cropSession != null) cropSession.close();
                if (diseaseSession != null) diseaseSession.close();
            } catch (Exception e) {
                Log.w(TAG, "Error closing ONNX sessions", e);
            }
            cropSession = null;
            diseaseSession = null;
            modelsReady = false;
        }
        executor.shutdownNow();
    }

    @PluginMethod
    public void getTtsStatus(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("ready", ttsReady);
        ret.put("teluguSupported", teluguTtsSupported);
        call.resolve(ret);
    }

    @PluginMethod
    public void speakTelugu(PluginCall call) {
        String text = call.getString("text", "").trim();
        if (text.isEmpty()) {
            call.resolve(new JSObject().put("spoken", false));
            return;
        }
        if (!ttsReady || tts == null || !teluguTtsSupported) {
            call.resolve(new JSObject().put("spoken", false).put("reason", "telugu_tts_unavailable"));
            return;
        }
        String uttId = UUID.randomUUID().toString();
        Bundle params = new Bundle();
        params.putString(TextToSpeech.Engine.KEY_PARAM_UTTERANCE_ID, uttId);
        int code = tts.speak(text, TextToSpeech.QUEUE_FLUSH, params, uttId);
        JSObject ret = new JSObject();
        ret.put("spoken", code == TextToSpeech.SUCCESS);
        ret.put("utteranceId", uttId);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopSpeaking(PluginCall call) {
        if (tts != null) {
            try { tts.stop(); } catch (Exception ignored) {}
        }
        call.resolve(new JSObject().put("stopped", true));
    }

    private boolean ensureModelsLoaded() {
        synchronized (modelLock) {
            if (modelsReady && cropSession != null && diseaseSession != null) {
                return true;
            }
            long t0 = System.nanoTime();
            try {
                File modelsDir = new File(getContext().getFilesDir(), "models");
                if (!modelsDir.exists() && !modelsDir.mkdirs()) {
                    initErrorTe = "ఫోన్ లోకల్ మోడల్ ఫోల్డర్ సృష్టించలేకపోయాము.";
                    return false;
                }

                String manifestStr = readAssetText("models/model_manifest.json");
                JSONObject manifest = new JSONObject(manifestStr);
                modelVersion = manifest.optString("model_version", "1.0.0-m11");
                JSONObject filesMeta = manifest.getJSONObject("files");

                String[] required = {"crop_classifier.onnx", "disease_classifier.onnx", "crop_classes.json", "disease_classes.json"};
                for (String fn : required) {
                    JSONObject fmeta = filesMeta.getJSONObject(fn);
                    String expectedSha = fmeta.getString("sha256");
                    File outFile = new File(modelsDir, fn);
                    if (!outFile.exists() || !sha256File(outFile).equalsIgnoreCase(expectedSha)) {
                        copyAsset("models/" + fn, outFile);
                        String actualSha = sha256File(outFile);
                        if (!actualSha.equalsIgnoreCase(expectedSha)) {
                            initErrorTe = "మోడల్ ఫైల్ (" + fn + ") దెబ్బతింది. దయచేసి యాప్‌ను మళ్ళీ ఇన్‌స్టాల్ చేయండి.";
                            return false;
                        }
                    }
                }

                JSONObject cropMeta = new JSONObject(readFileText(new File(modelsDir, "crop_classes.json")));
                JSONArray cArr = cropMeta.getJSONArray("classes");
                cropClasses.clear();
                for (int i = 0; i < cArr.length(); i++) cropClasses.add(cArr.getString(i));

                JSONObject disMeta = new JSONObject(readFileText(new File(modelsDir, "disease_classes.json")));
                JSONArray dArr = disMeta.getJSONArray("classes");
                diseaseClasses.clear();
                for (int i = 0; i < dArr.length(); i++) diseaseClasses.add(dArr.getString(i));

                if (ortEnv == null) ortEnv = OrtEnvironment.getEnvironment();
                OrtSession.SessionOptions opts = new OrtSession.SessionOptions();
                opts.setIntraOpNumThreads(2);

                cropSession = ortEnv.createSession(new File(modelsDir, "crop_classifier.onnx").getAbsolutePath(), opts);
                diseaseSession = ortEnv.createSession(new File(modelsDir, "disease_classifier.onnx").getAbsolutePath(), opts);

                loadTimeMs = Math.round(((System.nanoTime() - t0) / 1e6) * 100.0) / 100.0;
                modelsReady = true;
                initErrorTe = "";
                Log.i(TAG, "ONNX models loaded in " + loadTimeMs + " ms (" + cropClasses.size() + " crops, " + diseaseClasses.size() + " diseases)");
                return true;
            } catch (Exception e) {
                Log.e(TAG, "Failed to load on-device ONNX models", e);
                initErrorTe = "లోకల్ AI మోడల్ లోడ్ కాలేదు: " + e.getMessage();
                modelsReady = false;
                return false;
            }
        }
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        executor.execute(() -> {
            boolean ok = ensureModelsLoaded();
            JSObject ret = new JSObject();
            ret.put("loaded", ok);
            ret.put("cropModelLoaded", cropSession != null);
            ret.put("diseaseModelLoaded", diseaseSession != null);
            ret.put("modelVersion", modelVersion);
            ret.put("loadTimeMs", loadTimeMs);
            ret.put("cropClassesCount", cropClasses.size());
            ret.put("diseaseClassesCount", diseaseClasses.size());
            ret.put("ttsReady", ttsReady);
            ret.put("teluguTtsSupported", teluguTtsSupported);
            ret.put("errorTe", initErrorTe);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void diagnoseImage(PluginCall call) {
        String b64 = call.getString("imageBase64", "");
        String cropHint = call.getString("cropHint", "").trim();
        if (b64 == null || b64.isEmpty()) {
            call.reject("Missing imageBase64");
            return;
        }
        executor.execute(() -> {
            if (!ensureModelsLoaded()) {
                call.reject(initErrorTe.isEmpty() ? "లోకల్ AI మోడల్ అందుబాటులో లేదు." : initErrorTe);
                return;
            }
            Bitmap bmp = null;
            Bitmap scaled = null;
            try {
                String cleanB64 = b64.contains(",") ? b64.substring(b64.indexOf(',') + 1) : b64;
                byte[] bytes = Base64.decode(cleanB64, Base64.DEFAULT);
                BitmapFactory.Options decodeOpts = new BitmapFactory.Options();
                decodeOpts.inPreferredConfig = Bitmap.Config.ARGB_8888;
                bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, decodeOpts);
                if (bmp == null) {
                    call.reject("చెల్లని లేదా దెబ్బతిన్న ఫోటో ఫైల్.");
                    return;
                }
                bmp = applyExifOrientation(bmp, bytes);

                // Stage 1: Plant presence & quality check
                JSObject quality = assessStage1Quality(bmp);
                Log.i(TAG, "Stage1 quality=" + quality.optString("quality_label") + " usable=" + quality.optBoolean("usable_for_crop_id") + " size=" + bmp.getWidth() + "x" + bmp.getHeight());
                if (!quality.getBoolean("usable_for_crop_id")) {
                    JSObject res = buildNonPlantResponse(quality);
                    call.resolve(res);
                    return;
                }

                // Aspect-preserving square center-crop for tall/wide phone photos before 224x224 resize
                Bitmap sqBmp = centerCropIfNeeded(bmp);
                scaled = Bitmap.createScaledBitmap(sqBmp, INPUT_SIZE, INPUT_SIZE, true);
                if (sqBmp != bmp) sqBmp.recycle();
                FloatBuffer inputBuf = bitmapToNchwFloatBuffer(scaled);
                long[] shape = new long[]{1, 3, INPUT_SIZE, INPUT_SIZE};

                long tCrop0 = System.nanoTime();
                float[] cropLogits;
                try (OnnxTensor tensor = OnnxTensor.createTensor(ortEnv, inputBuf, shape)) {
                    String inName = cropSession.getInputNames().iterator().next();
                    try (OrtSession.Result out = cropSession.run(Collections.singletonMap(inName, tensor))) {
                        float[][] raw = (float[][]) out.get(0).getValue();
                        cropLogits = raw[0];
                    }
                }
                double cropMs = Math.round(((System.nanoTime() - tCrop0) / 1e6) * 100.0) / 100.0;

                float[] cropProbs = softmax(cropLogits, SOFTMAX_TEMP);
                List<Integer> cropIdx = argsortDesc(cropProbs);
                int topCropIdx = cropIdx.get(0);
                float topCropConf = cropProbs[topCropIdx] * 100.0f;
                float secondCropConf = cropIdx.size() > 1 ? (cropProbs[cropIdx.get(1)] * 100.0f) : 0.0f;
                float cropMargin = topCropConf - secondCropConf;

                String identifiedCrop;
                boolean cropConfirmed;
                if (!cropHint.isEmpty()) {
                    identifiedCrop = cropHint;
                    cropConfirmed = true;
                } else if (topCropConf < 50.0f || cropMargin < 12.0f) {
                    // Calibrated gate: never run disease classifier on uncertain / OOD crop predictions
                    identifiedCrop = "Unknown";
                    cropConfirmed = false;
                } else {
                    identifiedCrop = cropClasses.get(topCropIdx);
                    cropConfirmed = true;
                }

                JSArray cropCandidates = new JSArray();
                for (int k = 0; k < Math.min(3, cropIdx.size()); k++) {
                    int idx = cropIdx.get(k);
                    JSObject cObj = new JSObject();
                    cObj.put("crop", cropClasses.get(idx));
                    cObj.put("confidence_percent", Math.round(cropProbs[idx] * 10000.0) / 100.0);
                    cropCandidates.put(cObj);
                }

                JSObject res = new JSObject();
                res.put("success", true);
                res.put("mode", "offline");
                res.put("execution_location", "android_on_device");
                res.put("engine", "android_onnxruntime:mobilenet_v3_small");
                res.put("model_version", modelVersion);
                res.put("image_quality", quality);

                JSObject cropIdObj = new JSObject();
                cropIdObj.put("identified_crop", identifiedCrop);
                cropIdObj.put("crop_confirmed", cropConfirmed);
                cropIdObj.put("crop_candidates", cropCandidates);
                cropIdObj.put("crop_inference_ms", cropMs);
                res.put("crop_identification", cropIdObj);

                if ("Unknown".equals(identifiedCrop)) {
                    res.put("stage_completed", 2);
                    res.put("disease_class", "Unknown___Uncertain");
                    res.put("disease_name", "పంట ఖచ్చితంగా గుర్తించబడలేదు");
                    res.put("confidence_percent", Math.round(topCropConf * 100.0) / 100.0);
                    res.put("uncertain", true);
                    res.put("diagnosis_state", "unknown_crop");
                    res.put("inference_ms", cropMs);
                    res.put("top_predictions", new JSArray());
                    call.resolve(res);
                    return;
                }

                // Stage 3: Crop-constrained disease inference
                inputBuf.rewind();
                long tDis0 = System.nanoTime();
                float[] disLogits;
                try (OnnxTensor tensor = OnnxTensor.createTensor(ortEnv, inputBuf, shape)) {
                    String inName = diseaseSession.getInputNames().iterator().next();
                    try (OrtSession.Result out = diseaseSession.run(Collections.singletonMap(inName, tensor))) {
                        float[][] raw = (float[][]) out.get(0).getValue();
                        disLogits = raw[0];
                    }
                }
                double disMs = Math.round(((System.nanoTime() - tDis0) / 1e6) * 100.0) / 100.0;

                String prefix = identifiedCrop.toLowerCase(Locale.ROOT).split("/")[0].trim() + "___";
                List<Integer> filtered = new ArrayList<>();
                for (int i = 0; i < diseaseClasses.size(); i++) {
                    if (diseaseClasses.get(i).toLowerCase(Locale.ROOT).startsWith(prefix)) {
                        filtered.add(i);
                    }
                }
                if (filtered.isEmpty()) {
                    for (int i = 0; i < diseaseClasses.size(); i++) filtered.add(i);
                }

                float[] subLogits = new float[filtered.size()];
                for (int i = 0; i < filtered.size(); i++) subLogits[i] = disLogits[filtered.get(i)];
                float[] subProbs = softmax(subLogits, SOFTMAX_TEMP);

                List<Integer> subOrder = argsortDesc(subProbs);
                JSArray topPreds = new JSArray();
                for (int k = 0; k < Math.min(3, subOrder.size()); k++) {
                    int sIdx = subOrder.get(k);
                    int origIdx = filtered.get(sIdx);
                    JSObject pObj = new JSObject();
                    pObj.put("class_name", diseaseClasses.get(origIdx));
                    pObj.put("confidence", Math.round(subProbs[sIdx] * 10000.0) / 10000.0);
                    pObj.put("confidence_percent", Math.round(subProbs[sIdx] * 10000.0) / 100.0);
                    topPreds.put(pObj);
                }

                int bestOrigIdx = filtered.get(subOrder.get(0));
                String bestCls = diseaseClasses.get(bestOrigIdx);
                float bestDisConf = subProbs[subOrder.get(0)] * 100.0f;
                String disPart = bestCls.contains("___") ? bestCls.split("___", 2)[1] : bestCls;
                boolean isHealthy = bestCls.toLowerCase(Locale.ROOT).contains("healthy");
                String qLabel = quality.getString("quality_label");
                boolean uncertain = bestDisConf < 50.0f || !cropConfirmed || "Low".equals(qLabel) || "Very Low".equals(qLabel);

                res.put("stage_completed", 3);
                res.put("disease_class", bestCls);
                res.put("disease_name", disPart);
                res.put("is_healthy", isHealthy);
                res.put("confidence_percent", Math.round(bestDisConf * 100.0) / 100.0);
                res.put("uncertain", uncertain);
                res.put("diagnosis_state", isHealthy ? "healthy" : (uncertain ? "uncertain" : "recognized_disease"));
                res.put("inference_ms", Math.round((cropMs + disMs) * 100.0) / 100.0);
                res.put("disease_inference_ms", disMs);
                res.put("top_predictions", topPreds);
                call.resolve(res);
            } catch (Exception e) {
                Log.e(TAG, "On-device inference error", e);
                call.reject("ఆఫ్‌లైన్ పరీక్ష విఫలమైంది: " + e.getMessage());
            } finally {
                if (scaled != null && scaled != bmp) scaled.recycle();
                if (bmp != null) bmp.recycle();
            }
        });
    }

    private static Bitmap centerCropIfNeeded(Bitmap bmp) {
        int w = bmp.getWidth();
        int h = bmp.getHeight();
        int minDim = Math.min(w, h);
        int maxDim = Math.max(w, h);
        if (minDim <= 0 || (maxDim / (float) minDim) <= 1.35f) {
            return bmp;
        }
        int x = (w - minDim) / 2;
        int y = (h - minDim) / 2;
        return Bitmap.createBitmap(bmp, x, y, minDim, minDim);
    }

    private static Bitmap applyExifOrientation(Bitmap bmp, byte[] bytes) {
        try {
            ExifInterface exif = new ExifInterface(new ByteArrayInputStream(bytes));
            int orientation = exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
            Matrix m = new Matrix();
            if (orientation == ExifInterface.ORIENTATION_ROTATE_90) m.postRotate(90);
            else if (orientation == ExifInterface.ORIENTATION_ROTATE_180) m.postRotate(180);
            else if (orientation == ExifInterface.ORIENTATION_ROTATE_270) m.postRotate(270);
            else if (orientation == ExifInterface.ORIENTATION_FLIP_HORIZONTAL) m.preScale(-1, 1);
            else if (orientation == ExifInterface.ORIENTATION_FLIP_VERTICAL) m.preScale(1, -1);
            else return bmp;
            Bitmap rotated = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
            if (rotated != bmp) bmp.recycle();
            return rotated;
        } catch (Exception e) {
            return bmp;
        }
    }

    private FloatBuffer bitmapToNchwFloatBuffer(Bitmap bmp) {
        int[] pixels = new int[INPUT_SIZE * INPUT_SIZE];
        bmp.getPixels(pixels, 0, INPUT_SIZE, 0, 0, INPUT_SIZE, INPUT_SIZE);
        FloatBuffer fb = FloatBuffer.allocate(3 * INPUT_SIZE * INPUT_SIZE);
        int plane = INPUT_SIZE * INPUT_SIZE;
        for (int i = 0; i < plane; i++) {
            int px = pixels[i];
            float r = ((px >> 16) & 0xFF) / 255.0f;
            float g = ((px >> 8) & 0xFF) / 255.0f;
            float b = (px & 0xFF) / 255.0f;
            fb.put(i, (r - MEAN[0]) / STD[0]);
            fb.put(plane + i, (g - MEAN[1]) / STD[1]);
            fb.put(2 * plane + i, (b - MEAN[2]) / STD[2]);
        }
        fb.rewind();
        return fb;
    }

    private JSObject assessStage1Quality(Bitmap bmp) throws Exception {
        int origW = bmp.getWidth();
        int origH = bmp.getHeight();
        Bitmap small = Bitmap.createScaledBitmap(bmp, 96, 96, true);
        int[] px = new int[96 * 96];
        small.getPixels(px, 0, 96, 0, 0, 96, 96);
        small.recycle();

        int total = 96 * 96;
        double sumB = 0.0, sumSq = 0.0;
        int green = 0, yellow = 0, brown = 0, blue = 0, darkUi = 0;
        double edgeSum = 0.0;
        int[] gray = new int[total];
        int[] rr = new int[total], gg = new int[total], bb = new int[total];

        for (int i = 0; i < total; i++) {
            int r = Color.red(px[i]);
            int g = Color.green(px[i]);
            int b = Color.blue(px[i]);
            rr[i] = r; gg[i] = g; bb[i] = b;
            double br = (r + g + b) / 3.0;
            sumB += br;
            sumSq += br * br;
            gray[i] = (int) (0.299 * r + 0.587 * g + 0.114 * b);

            if (g > r * 1.04 && g > b * 1.06 && g > 28) green++;
            if (r > 120 && g > 105 && b < 95 && r > b * 1.3) yellow++;
            if (r > 75 && g > 40 && g < 130 && b < 90 && r > g * 1.12) brown++;
            if (b > r * 1.25 && b > g * 1.15 && b > 70) blue++;
            if (r < 45 && g < 55 && b < 45) darkUi++;
        }

        int flatCount = 0, flatChecks = 0;
        for (int y = 0; y < 95; y++) {
            for (int x = 0; x < 95; x++) {
                int idx = y * 96 + x;
                double dx = (Math.abs(rr[idx + 1] - rr[idx]) + Math.abs(gg[idx + 1] - gg[idx]) + Math.abs(bb[idx + 1] - bb[idx])) / 3.0;
                double dy = (Math.abs(rr[idx + 96] - rr[idx]) + Math.abs(gg[idx + 96] - gg[idx]) + Math.abs(bb[idx + 96] - bb[idx])) / 3.0;
                if (dx < 2.2) flatCount++;
                if (dy < 2.2) flatCount++;
                flatChecks += 2;
            }
        }
        double flatFrac = (double) flatCount / Math.max(1, flatChecks);
        double darkUiFrac = (double) darkUi / total;

        for (int y = 1; y < 95; y++) {
            for (int x = 1; x < 95; x++) {
                int idx = y * 96 + x;
                int dx = Math.abs(gray[idx + 1] - gray[idx - 1]);
                int dy = Math.abs(gray[idx + 96] - gray[idx - 96]);
                edgeSum += (dx + dy) * 0.5;
            }
        }

        double brightness = sumB / total;
        double std = Math.sqrt(Math.max(0.0, (sumSq / total) - brightness * brightness));
        double sharpness = edgeSum / (94 * 94);
        double greenFrac = (double) green / total;
        double yellowFrac = (double) yellow / total;
        double brownFrac = (double) brown / total;
        double blueFrac = (double) blue / total;
        double plantSignal = greenFrac + yellowFrac + brownFrac;

        boolean isBlurry = sharpness < 9.0;
        boolean isDark = brightness < 55.0;
        boolean usable = true;
        String reasonTe = "మొక్క/ఆకు గుర్తించబడింది.";
        String qLabel;

        if ((darkUiFrac > 0.42 && flatFrac > 0.38) || (flatFrac > 0.78 && greenFrac < 0.08)) {
            usable = false;
            qLabel = "Very Low";
            reasonTe = "ఈ ఫోటోలో పంట మొక్క స్పష్టంగా గుర్తించబడలేదు (స్క్రీన్‌షాట్ లేదా ఇతర చిత్రం కావచ్చు). దయచేసి మొక్క ఆకును దగ్గరగా ఫోటో తీయండి.";
        } else if (brightness < 8.0 && std < 5.0) {
            usable = false;
            qLabel = "Very Low";
            reasonTe = "ఫోటో పూర్తిగా చీకటిగా ఉంది. దయచేసి వెలుతురులో ఫోటో తీయండి.";
        } else if (greenFrac < 0.015 && yellowFrac < 0.05 && brownFrac < 0.15) {
            usable = false;
            qLabel = "Very Low";
            reasonTe = "ఈ ఫోటోలో పంట లేదా ఆకు స్పష్టంగా కనిపించడం లేదు. దయచేసి పంట ఆకును దగ్గరగా ఫోటో తీయండి.";
        } else if ((blueFrac > 0.45 && plantSignal < 0.08) || (plantSignal < 0.04 && std < 12.0)) {
            usable = false;
            qLabel = "Very Low";
            reasonTe = "ఈ ఫోటోలో పంట లేదా ఆకు స్పష్టంగా కనిపించడం లేదు. దయచేసి పంట ఆకును దగ్గరగా ఫోటో తీయండి.";
        } else if (!isBlurry && !isDark && origW >= 120 && origH >= 120) {
            qLabel = "Good";
        } else if ((isBlurry && !isDark) || (!isBlurry && isDark)) {
            qLabel = (sharpness < 5.5 || brightness < 32.0) ? "Low" : "Medium";
        } else {
            qLabel = (sharpness < 5.0 && brightness < 30.0) ? "Very Low" : "Low";
        }

        JSObject q = new JSObject();
        q.put("stage", 1);
        q.put("plant_present", usable);
        q.put("usable_for_crop_id", usable);
        q.put("quality_label", qLabel);
        q.put("is_blurry", isBlurry);
        q.put("is_dark", isDark);
        q.put("reason_te", reasonTe);
        return q;
    }

    private JSObject buildNonPlantResponse(JSObject quality) throws Exception {
        JSObject res = new JSObject();
        res.put("success", true);
        res.put("mode", "offline");
        res.put("execution_location", "android_on_device");
        res.put("engine", "android_onnxruntime:stage1_guard");
        res.put("stage_completed", 1);
        res.put("image_quality", quality);
        JSObject cropId = new JSObject();
        cropId.put("identified_crop", "Unknown");
        cropId.put("crop_confirmed", false);
        cropId.put("crop_candidates", new JSArray());
        res.put("crop_identification", cropId);
        res.put("disease_class", "non_plant");
        res.put("disease_name", "పంట గుర్తించబడలేదు");
        res.put("confidence_percent", 0.0);
        res.put("uncertain", true);
        res.put("diagnosis_state", "non_leaf");
        res.put("top_predictions", new JSArray());
        return res;
    }

    private static float[] softmax(float[] logits, float temp) {
        float max = Float.NEGATIVE_INFINITY;
        for (float v : logits) if (v > max) max = v;
        float[] exps = new float[logits.length];
        float sum = 0.0f;
        for (int i = 0; i < logits.length; i++) {
            exps[i] = (float) Math.exp((logits[i] - max) / Math.max(0.1f, temp));
            sum += exps[i];
        }
        for (int i = 0; i < exps.length; i++) exps[i] /= Math.max(1e-9f, sum);
        return exps;
    }

    private static List<Integer> argsortDesc(float[] arr) {
        List<Integer> idx = new ArrayList<>();
        for (int i = 0; i < arr.length; i++) idx.add(i);
        idx.sort((a, b) -> Float.compare(arr[b], arr[a]));
        return idx;
    }

    private void copyAsset(String assetPath, File dest) throws Exception {
        try (InputStream in = new BufferedInputStream(getContext().getAssets().open(assetPath));
             FileOutputStream out = new FileOutputStream(dest)) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        }
    }

    private String readAssetText(String assetPath) throws Exception {
        try (InputStream in = getContext().getAssets().open(assetPath)) {
            byte[] data = in.readAllBytes();
            return new String(data, StandardCharsets.UTF_8);
        }
    }

    private String readFileText(File f) throws Exception {
        try (FileInputStream in = new FileInputStream(f)) {
            byte[] data = in.readAllBytes();
            return new String(data, StandardCharsets.UTF_8);
        }
    }

    private static String sha256File(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new BufferedInputStream(new FileInputStream(f))) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        }
        byte[] dig = md.digest();
        StringBuilder sb = new StringBuilder();
        for (byte b : dig) sb.append(String.format("%02x", b));
        return sb.toString();
    }
}
