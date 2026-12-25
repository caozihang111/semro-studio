# SEMRO Studio 容器镜像（演示后端，零第三方依赖）
# 注意：容器内需监听 0.0.0.0 才能被端口映射访问；默认只建议映射到宿主机 127.0.0.1。
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    SEMRO_HOST=0.0.0.0 \
    SEMRO_PORT=8765 \
    SEMRO_BACKEND=demo \
    SEMRO_DB=/data/semro.db

WORKDIR /app
COPY . /app
RUN mkdir -p /data /app/runtime && useradd -m -u 10001 semro && chown -R semro:semro /data /app
USER semro
VOLUME ["/data"]
EXPOSE 8765

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD python -c "import os,urllib.request; urllib.request.urlopen('http://127.0.0.1:'+os.environ.get('SEMRO_PORT','8765')+'/api/health', timeout=3)" || exit 1

CMD ["python", "app.py", "--host", "0.0.0.0", "--port", "8765", "--backend", "demo"]
