FROM python:3.14.3-slim

WORKDIR /app

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1

COPY requirements.runtime.txt .

RUN pip install --only-binary=:all: -r requirements.runtime.txt

COPY backend/ ./backend/
COPY src/ ./src/

RUN mkdir -p /app/models /app/dataset/processed

RUN useradd --create-home --uid 10001 sensefusion

USER sensefusion

EXPOSE 8000

CMD ["python", "-m", "uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]