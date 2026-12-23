"""Check the reference package and its sample data. Run with Python 3.9+."""
from pathlib import Path
import datetime as dt
import collections
import json
import re
import struct
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
def read(path):
    return (ROOT / path).read_text(encoding="utf-8")
def data(path):
    return json.loads(read(path))
def png(path, size):
    with (ROOT / path).open("rb") as f:
        header = f.read(26)
    assert header[:8] == b"\x89PNG\r\n\x1a\n" and struct.unpack(">II", header[16:24]) == size, path

if not __debug__:
    raise RuntimeError("Run without -O so checks are enabled.")
spec = data("spec/screens.json")
tokens = data("spec/tokens.json")
samples = data("spec/fixtures.json")
index = {s["id"]:s for s in spec["states"]}
assert set(index) == {"s"+str(i) for i in range(1,88)}
assert len(spec["boards"]) == 11
board_ids = [k for b in spec["boards"] for k in b["leftToRight"]]
assert len(board_ids) == len(set(board_ids)) == 33
assert set(board_ids) == {s["id"] for s in index.values() if "images" in s}
assert sum(s["hasThemeButton"] for s in index.values()) == 33
assert set(range(1,175)) == {n for s in index.values() for n in s["pdfPages"].values()}
for b in spec["boards"]:
    for k,pos in zip(b["leftToRight"],["left","middle","right"]):
        assert index[k]["boardPage"] == b["page"] and index[k]["position"] == pos
for p in ["boards","walkthrough"]:
    with (ROOT / "reference" / (p+".pdf")).open("rb") as fp:
        assert fp.read(5)==b"%PDF-"
viewer = read("reference/viewer.html")
payload = json.loads(viewer.split('<script type="application/json" id="data">')[1].split('</script>')[0])
for mode in ("dark","day"):
    assert set(payload["views"][mode]) == set(index)
    for k,state in index.items():
        html = payload["views"][mode][k]
        assert f'id="{k}"' in html
        assert ('data-appearance="switch"' in html) == state["hasThemeButton"]
        hits = {"s"+n for n in re.findall(r'data-screen="([0-9]+)"', html)} - {k}
        assert hits == set(state["prototypeDestinations"]) and hits <= index.keys(), k
        if k in board_ids:
            png(state["images"][mode], tuple(tokens["layout"]["referenceViewport"]))
    assert len(tokens[mode]["stage"]) == 4 and len(tokens[mode]["vital"]) == 5
pending,visited = ["s41"],set()
while pending:
    k = pending.pop()
    if k not in visited:
        visited.add(k)
        pending.extend(index[k]["prototypeDestinations"])
assert visited == set(index)
print("11 boards, 66 PNGs and 87 connected states in each theme verified.")

sl = samples["sleep"]
start,end = [dt.datetime.fromisoformat(sl[k]) for k in ("startLocal","endLocal")]
mins = int((end-start).total_seconds()/60)
totals = collections.Counter()
t = 0
for interval in sl["segments"]:
    assert interval["fromMinute"] == t < interval["toMinute"]
    totals[interval["stage"]] += interval["toMinute"]-t
    t = interval["toMinute"]
assert t == mins == sl["windowMin"] == 478 and totals == sl["byStageMin"]
asleep = mins-totals["Awake"]
assert asleep == sl["asleepMin"] == 462
assert round(asleep*100/mins,1) == sl["efficiencyPct"]
assert sl["targetMin"] == 480 and max(0,7*sl["targetMin"]-sum(sl["weekAsleepMin"])) == sl["weekDebtMin"] == 91
assert sum(samples["stress"]["duringSleep"]["minutesByLevel"]) == asleep
assert sum(samples["stress"]["awake"]["minutesByLevel"]) == 154
probes = set()
for probe in sl["probes"]:
    i = probe["sample"]
    m = sl["sampleOffsetsMin"][i]
    assert m == probe["offsetMin"] and (start+dt.timedelta(minutes=m)).strftime("%H:%M") == probe["localTime"]
    assert next(j["stage"] for j in sl["segments"] if j["fromMinute"]<=m<j["toMinute"]) == probe["stage"]
    for v in samples["vitals"]:
        sid = probe["stateIds"][v["id"]]
        probes.add(sid)
        assert v["overnightPlot"][i] == probe["values"][v["id"]]
        assert round(sum(v["overnightPlot"])/len(v["overnightPlot"]),2) == v["overnightDisplayAverage"]
        assert index[sid]["hasThemeButton"] and probe["localTime"] in index[sid]["title"]
        for mode,views in payload["views"].items():
            markup = views[sid]
            assert probe["localTime"] in markup
            assert str(probe["values"][v["id"]]) + ("" if v["id"] == "spo2" else " ") + ("brpm" if v["id"] == "respiratoryRate" else v["unit"]) in markup
assert len(probes)==25
print("Sleep intervals, debt, stress totals and 25 overlay probes verified.")

nutrition=samples["nutrition"]
add=nutrition["add"]
assert sum(i[2] for meal in nutrition["meals"] for i in meal["items"]) == nutrition["beforeKcal"]
assert nutrition["beforeKcal"]+add["grams"]*add["kcalPer100g"]/100 == nutrition["afterKcal"]
assert [a+b for a,b in zip(nutrition["consumedGrams"],add["gramsPerMacro"])] == nutrition["afterGrams"]
training=samples["training"]
assert sum(e["sets"]*e["reps"]*e["kg"]*(2 if e["perHand"] else 1) for e in training["exercise"]) == training["volumeKg"]
assert sum(e["sets"] for e in training["exercise"]) == training["sets"] == 15
assert sum(training["weeklyPlannedSetsByPrimary"].values()) == 60
for items in data("assets/catalogue.json").values():
    for item in items:
        png("assets/"+item["path"],(418,418))
png("assets/training-hero.png",(1729,910))
regions=set()
for svg in (ROOT/"assets").rglob("*.svg"):
    for node in ET.parse(svg).iter():
        if "data-muscle" in node.attrib:
            regions.add(node.attrib["data-muscle"])
for e in training["exercise"]:
    keys=e["mapKeys"]
    assert set(keys["secondary"]+[keys["primary"]]) <= regions
for path in ROOT.rglob("*.md"):
    for dest in re.findall(r'\]\(([^)]+)\)', path.read_text(encoding="utf-8")):
        assert (path.parent/dest).exists(),dest
print("Nutrition, training, media and document links verified. This checks the kit only.")
