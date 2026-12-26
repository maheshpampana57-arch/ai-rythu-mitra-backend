FROM python:3.12-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app.py voice_ws.py knowledge_base.json ./
COPY voice_providers/ ./voice_providers/
COPY crop_diagnosis/ ./crop_diagnosis/
COPY models/ ./models/
COPY static/ ./static/

ENV PORT=8000
EXPOSE 8000

CMD ["sh", "-c", "uvicorn app:app --host 0.0.0.0 --port ${PORT:-8000}"]
