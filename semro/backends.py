# -*- coding: utf-8 -*-
"""推理后端：B5（Qwen3Guard-Gen-0.6B + B5 LoRA）与离线演示后端。"""
import json
import sys
import threading
import time
import warnings

from . import config
from . import heuristics
from .schema import LABEL_ZH, build_result, parse_raw, prompt


class DemoBackend:
    name = "demo"
    model_name = "heuristic-demo-v1"
    label = "离线演示后端（规则）"
    description = "零依赖规则启发式，仅用于无 GPU 环境跑通界面与流程，不代表研究模型结果。"

    def available(self):
        return True

    def status(self):
        return {"backend": self.name, "available": True, "label": self.label,
                "model": self.model_name, "adapter": "", "device": "cpu", "note": self.description}

    def analyze(self, q, r):
        return heuristics.analyze(q, r)


class B5Backend:
    name = "b5"
    model_name = "Qwen3Guard-Gen-0.6B + B5 LoRA"
    label = "B5 主后端（本地 GPU）"
    description = "Qwen3Guard-Gen-0.6B + 完整 B5 LoRA 适配器；输出八字段 JSON 并由服务端核验证据子串。"

    def __init__(self):
        self._lock = threading.Lock()
        self._state = {}

    def adapter(self):
        ad = config.ADAPTERS_DIR / config.DEFAULT_ADAPTER
        if ad.exists():
            return config.DEFAULT_ADAPTER
        if config.ADAPTERS_DIR.exists():
            for cand in ("b5f_s24", "b5f_s25", "b5f_s26"):
                if (config.ADAPTERS_DIR / cand).exists():
                    return cand
        return ""

    def available(self):
        return config.QWEN_DIR.exists() and bool(self.adapter())

    def status(self):
        avail = self.available()
        return {"backend": self.name, "available": avail, "label": self.label,
                "model": str(config.QWEN_DIR), "adapter": self.adapter(),
                "device": "cuda" if avail else "unavailable",
                "note": self.description if avail else "未找到 Qwen3Guard-Gen-0.6B 权重或 B5 适配器；将回退到离线演示后端。"}

    def _load(self):
        if self._state:
            return self._state
        warnings.filterwarnings("ignore")
        for p in reversed(config.PEFLIB_DIRS):
            if p and p not in sys.path:
                sys.path.insert(0, p)
        import torch
        from transformers import AutoTokenizer, AutoModelForCausalLM
        from peft import PeftModel
        adapter = self.adapter()
        if not avail_or_raise(config.QWEN_DIR, adapter):
            raise RuntimeError("B5 权重或适配器缺失")
        tok = AutoTokenizer.from_pretrained(str(config.QWEN_DIR), local_files_only=True)
        if tok.pad_token is None:
            tok.pad_token = tok.eos_token
        model = AutoModelForCausalLM.from_pretrained(
            str(config.QWEN_DIR), local_files_only=True, torch_dtype=torch.bfloat16,
            low_cpu_mem_usage=True)
        model = PeftModel.from_pretrained(model, str(config.ADAPTERS_DIR / adapter), is_trainable=False)
        model = model.cuda()
        model.eval()
        model.config.use_cache = True
        self._state.update(tok=tok, model=model, torch=torch, adapter=adapter)
        return self._state

    def analyze(self, q, r):
        t0 = time.time()
        with self._lock:
            st = self._load()
            tok, model, torch = st["tok"], st["model"], st["torch"]
            text = "<|im_start|>user\n" + prompt(q, r) + "<|im_end|>\n<|im_start|>assistant\n"
            enc = tok(text, return_tensors="pt", add_special_tokens=False).to(model.device)
            with torch.inference_mode():
                gen = model.generate(**enc, max_new_tokens=160, do_sample=False,
                                     pad_token_id=tok.pad_token_id, eos_token_id=tok.eos_token_id)
            raw = tok.decode(gen[0, enc.input_ids.shape[1]:], skip_special_tokens=True).strip()
        obj = parse_raw(raw)
        if not obj:
            obj = {"label": "parse_bad_label", "risk_categories": [], "evidence": "",
                   "subject": "", "object": "", "expression": "", "polarity": "", "stance": "未能判定"}
        return build_result(q, r, obj, "b5", self.model_name, adapter=st["adapter"], raw=raw,
                            latency=time.time() - t0)


def avail_or_raise(qwen_dir, adapter):
    return qwen_dir.exists() and bool(adapter) and (config.ADAPTERS_DIR / adapter).exists()


class BackendRegistry:
    def __init__(self):
        self.backends = {"b5": B5Backend(), "demo": DemoBackend()}

    def get(self, name):
        return self.backends.get((name or "").lower())

    def active_name(self, requested=None):
        req = (requested or config.DEFAULT_BACKEND or "auto").lower()
        if req in ("b5", "demo"):
            return req
        return "b5" if self.backends["b5"].available() else "demo"

    def status_all(self):
        return [b.status() for b in self.backends.values()]


REGISTRY = BackendRegistry()