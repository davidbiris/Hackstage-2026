"""Turns a detected anomaly into the words and the suggested action shown to the organizer."""
from .pois import Poi

_FLOW_NOUN = {"toilet": "people leaving", "bar": "people served", "food": "people served",
              "gate": "entries", "experience": "visitors leaving"}


def describe(kind: str, poi: Poi, level: int, info: dict, redirect: Poi | None) -> tuple[str, str]:
    obs, base, dev = info.get("observed", 0), info.get("baseline", 0), info.get("deviation_pct", 0)
    other = ""
    if redirect:
        walk = info.get("redirect_walk_min") or 0
        other = f" Direct guests to {redirect.name}" + (f", {walk:.0f} min walk." if walk >= 1 else ", next to it.")

    if kind == "flow_drop":
        msg = f"{poi.name}: {_FLOW_NOUN[poi.type]} down to {obs:.0f}/min from a normal {base:.0f}/min ({dev:+.0f}%)."
        if info.get("queue"):
            msg += f" {info['queue']} people are waiting."
        if poi.type == "toilet":
            act = ["Check it on the next cleaning round.", "Send cleaning to check for blocked or closed stalls.",
                   "Send maintenance now." + other][level - 1]
        elif poi.type == "gate":
            act = ["Watch the lane.", "Check the scanners and open another lane.",
                   "Send a supervisor to the gate now." + other][level - 1]
        elif poi.type == "experience":
            act = ["Watch it.", "Call the operator.", "Send a supervisor to the attraction."][level - 1]
        else:
            act = ["Watch the queue.", "Check staffing and tills.", "Send a supervisor now." + other][level - 1]
        return msg, act

    if kind == "rush":
        msg = f"{poi.name}: arrivals at {obs:.0f}/min, normal is {base:.0f}/min ({dev:+.0f}%)."
        if poi.type == "gate":
            return msg, ["Keep the extra lanes open until the queue clears.", "Open more lanes at this gate.",
                         "Open every lane." + other][level - 1]
        return msg, ["Watch the queue.", "Add staff." + other, "Add staff." + other][level - 1]

    if kind == "exodus":
        if info.get("signal") == "count":
            msg = f"{poi.name} emptied in two minutes ({base:.0f} people down to {obs:.0f}) and nobody is going in."
        else:
            msg = f"{poi.name}: {obs:.0f} people left in one minute, normal is {base:.0f}/min."
        return msg, "Send security to investigate now."

    if kind == "crowd_leaving":
        return (f"{poi.name}: the audience is leaving {dev / 100 + 1:.1f} times faster than normal for a set.",
                "Check the show and the sound with the stage manager.")

    if kind == "evacuation":
        return (f"{poi.name}: {obs:.0f}% of the crowd left in the last minute.",
                "Send security and medics now and hold the show.")

    if kind == "overcrowding":
        msg = f"{poi.name} is at {obs:.0f}% of capacity ({info.get('count', 0)} of {poi.capacity})."
        return msg, "Slow entry to the stage area." if level < 3 else "Stop entry to the stage area and open the overflow exits."

    return f"{poi.name}: {kind}", ""
