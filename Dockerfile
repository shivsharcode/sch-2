FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
# Install system dependencies required by Playwright
RUN apt-get update && \
    apt-get install -y --no-install-recommends libatomic1 && \
    rm -rf /var/lib/apt/lists/*

# Install Python dependencies
RUN pip install --no-cache-dir -r requirements.txt

# Install Chromium and its system dependencies
RUN python -m playwright install --with-deps chromium

COPY . .
ENV PORT=8000 APP_DATA=/data COOKIE_SECURE=1
EXPOSE 8000
CMD ["python", "app.py"]
