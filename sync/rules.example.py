"""檔名規則範例：同步工具用 --rules 載入。Example filename rules, loaded with --rules.

classify(名稱, 備用日期) 回傳 (課程代號, 課程名, 排序, 標題, 日期字串)，
標題給 None 就沿用資料夾名；回傳 None 交給通用規則（名稱有日期就當講座）。
EXCLUDE 列出不要上架的資料夾／檔名開頭。
"""
from datetime import date
import re

EXCLUDE = ('draft-',)


def classify(name: str, fallback: date):
    # 例：「攝影課-03」→ 歸到「攝影課」，排第 3 集
    match = re.match(r'^攝影課-(\d+)', name)
    if match:
        n = int(match.group(1))
        return ('photo', '攝影課', [n], f'第 {n} 集', fallback.isoformat())
    return None
