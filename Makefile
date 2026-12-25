# SEMRO Studio —— 常用命令
PY ?= python
PORT ?= 8765

.PHONY: run demo test selftest selftest-b5 screenshots clean

run:            ## 启动服务（默认 auto 后端，127.0.0.1:8765）
	$(PY) app.py --port $(PORT)

demo:           ## 启动服务并强制离线演示后端
	$(PY) app.py --port $(PORT) --backend demo

test:           ## 单元测试（不启服务）
	$(PY) -m unittest discover -s tests -v

selftest:       ## 端到端自测（临时服务 + 临时数据库，演示后端）
	$(PY) scripts/selftest.py

selftest-b5:    ## 端到端自测 + 一次真实 B5 推理（需 GPU 环境）
	$(PY) scripts/selftest.py --with-b5

screenshots:    ## 重新生成 docs/screenshots（需先启动服务并安装 Chrome）
	pwsh -File scripts/take_screenshots.ps1

clean:          ## 清理运行时文件与缓存
	rm -rf runtime __pycache__ */__pycache__ .pytest_cache
