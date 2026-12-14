FROM python:3.13-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    TOURNAMENT_HOST=0.0.0.0 \
    PORT=10000

WORKDIR /app
COPY requirements.txt ./
RUN python -m pip install --no-cache-dir -r requirements.txt

RUN useradd --system --uid 10001 app
COPY app.py solver.py ./
COPY web/ ./web/
USER app

EXPOSE 10000
CMD ["python", "app.py"]
