FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && playwright install --with-deps chromium
COPY . .
ENV PORT=8000 APP_DATA=/data COOKIE_SECURE=1
EXPOSE 8000
CMD ["python", "app.py"]
