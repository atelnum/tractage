# Télécharge les rues de Romilly-sur-Seine depuis OpenStreetMap (API Overpass)
# et les enregistre dans rues.json, lu directement par l'appli.
import json, re, sys, time, unicodedata, urllib.parse, urllib.request

QUERY = """[out:json][timeout:90];
area["ref:INSEE"="10323"]["boundary"="administrative"]->.a;
way(area.a)["highway"~"^(trunk|primary|secondary|tertiary|residential|unclassified|living_street|pedestrian)$"]["name"];
out geom;"""
SERVERS = ["https://overpass-api.de/api/interpreter",
           "https://overpass.kumi.systems/api/interpreter",
           "https://overpass.private.coffee/api/interpreter"]

def slug(s):
    s = unicodedata.normalize("NFD", s)
    s = "".join(c for c in s if unicodedata.category(c) != "Mn").lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")[:120] or "rue"

data = None
for attempt in range(3):
    for url in SERVERS:
        try:
            req = urllib.request.Request(url, data=urllib.parse.urlencode({"data": QUERY}).encode(),
                                         headers={"User-Agent": "tractage-romilly (github.com/atelnum/tractage)"})
            with urllib.request.urlopen(req, timeout=120) as r:
                j = json.load(r)
            if j.get("elements"):
                data = j; break
            print(url, ": aucune rue")
        except Exception as e:
            print(url, ":", e)
    if data: break
    time.sleep(20)
if not data:
    sys.exit("Impossible de récupérer les rues")

rues = {}
for e in data["elements"]:
    if e.get("type") != "way" or "geometry" not in e: continue
    name = e.get("tags", {}).get("name")
    if not name: continue
    rid = slug(name)
    rues.setdefault(rid, {"n": name, "g": []})["g"].append([[round(p["lat"], 5), round(p["lon"], 5)] for p in e["geometry"]])
out = sorted(rues.items(), key=lambda kv: kv[1]["n"])
with open("rues.json", "w", encoding="utf-8") as f:
    json.dump({"ville": "Romilly-sur-Seine", "maj": time.strftime("%Y-%m-%d"), "rues": out}, f, ensure_ascii=False, separators=(",", ":"))
print(len(out), "rues enregistrées")
