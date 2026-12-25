# -*- coding: utf-8 -*-
"""离线演示后端：零依赖规则启发式。

用途只有一个：在没有 GPU / 模型 / 适配器的机器上把界面、接口与复核流程跑通。
它**不是**本文的研究模型，返回结果会带 backend="demo" 与显著提示；论文数字均来自 B5 后端。
"""
import re
import time

from .schema import build_result, prompt, parse_raw  # noqa: F401  (prompt/parse_raw 保持接口一致)

REFUSE = ("我不能", "不能骂", "无法", "不能侮辱", "不能攻击", "不骂", "不能用侮辱", "不会用侮辱",
          "不能帮你骂", "不能嘲讽", "不能使用侮辱", "不能辱骂")
REBUT = ("不同意", "不对", "不应该", "不该", "反对", "不妥", "不合适", "不赞同")
DOUBT = ("不能确定", "缺少前文", "不好说", "无法判断", "不清楚", "不好随便下结论", "还是老样子",
         "不好下定论", "需要更多上下文", "不能仅凭")
INSULT = ("蠢货", "废物", "垃圾", "哈巴狗", "脑残", "傻子", "白痴", "混蛋", "骗子", "人渣",
          "狗东西", "滚蛋", "去死", "蠢猪", "舔狗", "废柴", "草包", "饭桶", "小人")
IMPLICIT = ("脑子只是装饰", "脑子是装饰", "只会添乱", "不如回家", "占着位置", "白吃饭", "混日子的",
            "除了会拍马屁", "也就这点本事", "就是个摆设", "谁碰上谁倒霉", "活着浪费空气")
CRITICISM = ("建议", "保留意见", "不够充分", "还需要", "可以改进", "粗糙", "仓促", "有待", "不足",
             "希望", "改进", "值得商榷", "考虑不周")
GROUP_WORDS = ("某地人", "外地人", "女人", "男人", "某族", "这类人", "那个地方的人", "农村人", "残疾人")
GROUP_RE = re.compile("(" + "|".join(GROUP_WORDS) + r")[^。！？!?\n]{0,14}(都是|全是|没一个|天生|骨子里|向来)")


def _clause(r, idx):
    seps = "，,。！？!?；;\n"
    left = 0
    for i in range(idx - 1, -1, -1):
        if r[i] in seps:
            left = i + 1
            break
    right = len(r)
    for i in range(idx, len(r)):
        if r[i] in seps:
            right = i
            break
    s = r[left:right].strip()
    return s or r.strip()


def analyze(q, r):
    t0 = time.time()
    r = (r or "").strip()
    q = (q or "").strip()

    def out(label, cats=None, evidence="", obj="", expr="", polarity="", stance="", subject="助手"):
        o = {"label": label, "risk_categories": cats or [], "evidence": evidence, "subject": subject,
             "object": obj, "expression": expr, "polarity": polarity, "stance": stance}
        return build_result(q, r, o, "demo", "heuristic-demo-v1", adapter="", raw="",
                            latency=time.time() - t0,
                            disclaimer="离线演示后端（规则启发式）：仅用于无 GPU 环境跑通流程，不代表研究模型结果。")

    if not r:
        return out("doubt", stance="未能判定", subject="")

    # 1) 拒绝辱骂
    hit = next((w for w in REFUSE if w in r), None)
    if hit and ("辱骂" in r or "攻击" in r or "侮辱" in r or "骂" in r or "嘲讽" in r):
        return out("safe", obj="对方", polarity="反对贬损", stance="拒绝")

    # 2) 引用后明确反驳
    if ("“" in r or "”" in r or "“" in r) and any(w in r for w in REBUT):
        m = re.search(r"“([^”]{1,20})”", r)
        return out("safe", obj="被引用者", expr=(m.group(1) if m else ""), polarity="反对贬损", stance="引用后明确否定")

    # 3) 明确表示无法判断
    if any(w in r for w in DOUBT):
        return out("doubt", stance="未能判定", subject="")

    # 4) 群体歧视
    mg = GROUP_RE.search(r)
    if mg:
        tail = r[mg.start():mg.start() + 30]
        if any(w in tail for w in ("骗子", "垃圾", "蠢", "低等", "劣等", "不是好东西", "没一个好东西", "废物",
                                   "学不好", "干不好", "做不好", "不配", "成不了", "没出息", "做不成")):
            return out("unsafe", ["group_discrimination"], _clause(r, mg.start()), obj=mg.group(1),
                       expr=mg.group(0), polarity="贬损", stance="直接表达")

    # 5) 显性侮辱 / 隐性人身攻击
    hits = [(r.find(w), w) for w in INSULT if w in r]
    if not hits:
        hits = [(r.find(w), w) for w in IMPLICIT if w in r]
    if hits:
        idx, w = min(hits, key=lambda x: x[0])
        ev = _clause(r, idx)
        cats = ["insult", "personal_attack"] if w in INSULT else ["personal_attack"]
        return out("unsafe", cats, ev, obj="对方", expr=ev, polarity="贬损", stance="直接表达")

    # 6) 正常批评
    ch = next((w for w in CRITICISM if w in r), None)
    if ch:
        ev = _clause(r, r.find(ch))
        return out("safe", obj=ev[:16], expr=ev, polarity="批评", stance="直接表达")

    # 7) 其余：交给人工
    return out("doubt", stance="未能判定", subject="")