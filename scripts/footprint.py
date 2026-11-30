#!/usr/bin/env python3
"""
Tiny household carbon footprint: Octopus Energy meter data x Climatiq emission factors.

Same core method as corporate carbon accounting (GHG Protocol / IFS Zero):
    activity data (kWh)  x  emission factor (kgCO2e/kWh)  =  emissions (kgCO2e)
    Gas burned in your boiler   -> Scope 1 (direct combustion)
    Grid electricity you import -> Scope 2 (location-based: the average UK grid factor)

Env vars:
    OCTOPUS_API_KEY        - from octopus.energy/dashboard/new/accounts/personal-details/api-access
    OCTOPUS_ACCOUNT        - e.g. A-1234ABCD
    CLIMATIQ_API_KEY       - from app.climatiq.io
  optional:
    OCTOPUS_GAS_UNIT       - "m3" (SMETS2 meters, default) or "kWh" (SMETS1)
    CLIMATIQ_DATA_VERSION  - default "^21"
    CLIMATIQ_ELEC_FACTOR_ID / CLIMATIQ_GAS_FACTOR_ID - pin specific factor IDs

Usage:  python3 footprint.py [days]     (default 365)
"""
import base64, json, os, sys, urllib.parse, urllib.request
from collections import defaultdict
from datetime import datetime, timedelta, timezone

OCTOPUS = "https://api.octopus.energy/v1"
CLIMATIQ = "https://api.climatiq.io/data/v1"
DATA_VERSION = os.environ.get("CLIMATIQ_DATA_VERSION", "^39")

# Ofgem standard conversion for gas: m3 -> kWh
GAS_VOLUME_CORRECTION = 1.02264
GAS_CALORIFIC_VALUE = 39.5  # MJ/m3, typical GB value


def http(url, headers=None, body=None):
    req = urllib.request.Request(url, headers=headers or {}, method="POST" if body else "GET",
                                 data=json.dumps(body).encode() if body else None)
    if body:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        sys.exit(f"HTTP {e.code} from {url.split('?')[0]}: {e.read().decode()[:400]}")


# ---------- Octopus: activity data ----------

def octo(path, params=None):
    key = os.environ["OCTOPUS_API_KEY"]
    auth = base64.b64encode(f"{key}:".encode()).decode()
    url = f"{OCTOPUS}{path}" + ("?" + urllib.parse.urlencode(params) if params else "")
    return http(url, {"Authorization": f"Basic {auth}"})


def consumption(path, since):
    """Sum all readings since `since`, grouped by month. Follows pagination."""
    data = octo(path, {"period_from": since.isoformat(), "group_by": "day", "page_size": 25000})
    monthly = defaultdict(float)
    while True:
        for r in data["results"]:
            monthly[r["interval_start"][:7]] += r["consumption"]
        if not data.get("next"):
            break
        data = octo(data["next"].replace(OCTOPUS, ""))
    return dict(sorted(monthly.items()))


def first_meter_with_data(kind, point_id, meters, since):
    for m in reversed(meters):  # newest meter first
        months = consumption(f"/{kind}-meter-points/{point_id}/meters/{m['serial_number']}/consumption/", since)
        if months:
            return months
    return {}


# ---------- Climatiq: emission factors ----------

def climatiq_headers():
    return {"Authorization": f"Bearer {os.environ['CLIMATIQ_API_KEY']}"}


def find_factor(activity_id, scope):
    """Latest UK-government factor for this activity valid for the GHG scope.
    Filtering on scope matters: the same activity_id also has well-to-tank (Scope 3.3) factors."""
    params = {"activity_id": activity_id, "region": "GB", "unit_type": "Energy",
              "data_version": DATA_VERSION, "results_per_page": 100}
    res = http(f"{CLIMATIQ}/search?{urllib.parse.urlencode(params)}", climatiq_headers())["results"]
    gov = [f for f in res if any(s in f["source"] for s in ("DESNZ", "BEIS")) and scope in f.get("scopes", [])]
    if not gov:
        sys.exit(f"No DESNZ/BEIS Scope {scope} factor for {activity_id}. Pin one with an env var.")
    return max(gov, key=lambda f: f["year"])


def estimate(factor_id, kwh):
    body = {"emission_factor": {"id": factor_id}, "parameters": {"energy": kwh, "energy_unit": "kWh"}}
    return http(f"{CLIMATIQ}/estimate", climatiq_headers(), body)


# ---------- main ----------

def main():
    days = int(sys.argv[1]) if len(sys.argv) > 1 else 365
    since = datetime.now(timezone.utc) - timedelta(days=days)

    account = octo(f"/accounts/{os.environ['OCTOPUS_ACCOUNT']}/")
    prop = account["properties"][0]

    elec = defaultdict(float)
    for mp in prop.get("electricity_meter_points", []):
        if mp.get("is_export"):
            continue  # solar export is not consumption
        for k, v in first_meter_with_data("electricity", mp["mpan"], mp["meters"], since).items():
            elec[k] += v

    gas = defaultdict(float)
    to_kwh = 1.0 if os.environ.get("OCTOPUS_GAS_UNIT", "m3") == "kWh" \
        else GAS_VOLUME_CORRECTION * GAS_CALORIFIC_VALUE / 3.6
    for mp in prop.get("gas_meter_points", []):
        for k, v in first_meter_with_data("gas", mp["mprn"], mp["meters"], since).items():
            gas[k] += v * to_kwh

    sources = []
    if elec:
        f = os.environ.get("CLIMATIQ_ELEC_FACTOR_ID") or find_factor("electricity-supply_grid-source_supplier_mix", "2")
        sources.append(("Scope 2", "Electricity", elec, f))
    if gas:
        f = os.environ.get("CLIMATIQ_GAS_FACTOR_ID") or find_factor("fuel-type_natural_gas-fuel_use_na", "1")
        sources.append(("Scope 1", "Gas", gas, f))
    if not sources:
        sys.exit("No consumption data returned by Octopus for that period.")

    print(f"\nCarbon footprint, last {days} days (since {since:%d %b %Y})\n")
    total = 0.0
    for scope, label, months, factor in sources:
        fid = factor if isinstance(factor, str) else factor["id"]
        kwh = sum(months.values())
        est = estimate(fid, kwh)
        kg = est["co2e"]
        total += kg
        ef = est["emission_factor"]
        print(f"{scope}  {label:<12} {kwh:>9,.0f} kWh  x  {kg / kwh:.4f} kgCO2e/kWh  =  {kg:>8,.1f} kgCO2e")
        print(f"         factor: {ef['name']} ({ef['source']} {ef['year']}, {ef['region']})")
        print("         monthly kgCO2e: " + "  ".join(f"{m}: {v * kg / kwh:.0f}" for m, v in months.items()))
        print()
    print(f"TOTAL    {total:,.1f} kgCO2e  ({total / 1000:.2f} tCO2e)")


if __name__ == "__main__":
    main()
