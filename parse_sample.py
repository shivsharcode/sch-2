from pathlib import Path
import pandas as pd
from schedule_parser import parse_monthwise_html

BASE = Path(__file__).resolve().parent
html = (BASE / "data" / "december_2026_monthwise_sample.html").read_text(encoding="utf-8")
events = parse_monthwise_html(html, "2026-12-02")
df = pd.DataFrame([event.to_dict() for event in events])
out = BASE / "output" / "december_2026_schedule.csv"
out.parent.mkdir(exist_ok=True)
df.to_csv(out, index=False)
print(df.to_string(index=False))
print(f"\nSaved {len(df)} records to: {out}")
