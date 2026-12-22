"""Independent USD cost calculator for the spreadsheet. No third-party imports."""
import json
import math
from pathlib import Path
import sys


def threshold(fixed, variable, api, capacity, ceiling):
    """Continuous equality and first cheaper whole request within the service envelope."""
    if api <= variable:
        return None, None
    n = fixed / (api-variable)
    first = math.floor(n) + 1
    return n / capacity, first if first <= capacity*ceiling else None


def compare(metrics, settings):
    b = settings["billing"]
    fixed = b["gpus"] * b["reserved_month_eur"] * b["usd_per_eur"] + b["ops_month"]
    def avg(key, field):
        return metrics[key][field]/metrics[key]["n"]
    result = []
    for load, w in settings["workloads"].items():
        share = w["agent_share"]
        hot = w["reuse_sessions"]
        ceiling = (1-w["headroom"])*w["window"]/w["peak"]
        if not (0 <= share <= 1 and 0 <= hot <= 1 and 0 < ceiling <= 1 and
                min(w["api_read"], w["api_write"]) >= 0 and w["api_read"]+w["api_write"] <= 1):
            raise ValueError(load)
        long_time = hot*avg("reuse", "seconds")+(1-hot)*avg("cold", "seconds")
        agent_in = share*avg("reuse","tokens")*b["input_factor"]
        short_in = (1-share)*avg("base","tokens")*b["input_factor"]
        reads = w["api_read"]*agent_in
        writes = w["api_write"]*agent_in
        outputs = b["output_factor"]*(share*avg("reuse","generated")+(1-share)*avg("base","generated"))
        for arm in ["base", "fp8", "small", "route"]:
            seconds = share*long_time + (1-share)*avg(arm,"seconds")
            capacity = b["hours"] * b["gpus"] * 3600 / seconds
            variable = b["variable_busy_hour"]*seconds/3600
            volume = w["requests"]
            for api_name, (plain, read, write, output) in settings["rates"].items():
                unit = (plain*(agent_in+short_in-reads-writes)+read*reads+write*writes+output*outputs)/1e6
                if load == "Batch":
                    unit *= b["batch_rate_factor"]
                u, first = threshold(fixed, variable, unit, capacity, ceiling)
                local = fixed + volume*variable
                result.append(dict(load=load, arm=arm, api=api_name, equality=u, first=first,
                                   limit=ceiling, utilization=volume/capacity, capacity=capacity,
                                   cost=local, api_cost=unit*volume,
                                   decision="Over capacity" if volume > capacity*ceiling else
                                   "Build" if local < unit*volume else "Tie" if local == unit*volume else "Buy"))
    return result


if __name__ == "__main__":
    stats = json.loads(Path(sys.argv[1]).read_text())
    rates = json.loads(Path("pricing.json").read_text())
    print(json.dumps(compare(stats, rates), indent=2))
