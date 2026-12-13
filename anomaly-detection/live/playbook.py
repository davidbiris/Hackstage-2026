"""Turns a detected anomaly into the words and the suggested action shown to the organizer."""
from .pois import Poi

_FLOW_NOUN = {"toilet": "ieșirile", "bar": "clienții serviți", "food": "clienții serviți",
              "gate": "intrările", "experience": "ieșirile vizitatorilor"}


def describe(kind: str, poi: Poi, level: int, info: dict, redirect: Poi | None) -> tuple[str, str]:
    obs, base, dev = info.get("observed", 0), info.get("baseline", 0), info.get("deviation_pct", 0)
    other = ""
    if redirect:
        walk = info.get("redirect_walk_min") or 0
        other = f" Îndrumă participanții către {redirect.name}" + (f", la {walk:.0f} min de mers." if walk >= 1 else ", chiar alături.")

    if kind == "flow_drop":
        msg = f"{poi.name}: {_FLOW_NOUN[poi.type]} au scăzut la {obs:.0f}/min, față de {base:.0f}/min în mod normal ({dev:+.0f}%)."
        if info.get("queue"):
            msg += f" Persoane la coadă: {info['queue']}."
        if poi.type == "toilet":
            act = ["Verifică la următoarea tură de curățenie.", "Trimite echipa de curățenie să verifice dacă sunt cabine înfundate sau închise.",
                   "Trimite acum echipa de mentenanță." + other][level - 1]
        elif poi.type == "gate":
            act = ["Urmărește culoarul.", "Verifică scanerele și deschide încă un culoar.",
                   "Trimite acum un supervizor la poartă." + other][level - 1]
        elif poi.type == "experience":
            act = ["Urmărește situația.", "Sună operatorul.", "Trimite un supervizor la atracție."][level - 1]
        else:
            act = ["Urmărește coada.", "Verifică personalul și casele de marcat.", "Trimite acum un supervizor." + other][level - 1]
        return msg, act

    if kind == "rush":
        msg = f"{poi.name}: sosiri la {obs:.0f}/min, față de {base:.0f}/min în mod normal ({dev:+.0f}%)."
        if poi.type == "gate":
            return msg, ["Ține culoarele suplimentare deschise până se golește coada.", "Deschide mai multe culoare la această poartă.",
                         "Deschide toate culoarele." + other][level - 1]
        return msg, ["Urmărește coada.", "Suplimentează personalul." + other, "Suplimentează personalul." + other][level - 1]

    if kind == "exodus":
        if info.get("signal") == "count":
            msg = f"{poi.name}: locul s-a golit în două minute (numărul de persoane a scăzut de la {base:.0f} la {obs:.0f}) și nu mai intră nimeni."
        else:
            msg = f"{poi.name}: ritmul plecărilor a ajuns la {obs:.0f}/min, față de {base:.0f}/min în mod normal."
        return msg, "Trimite acum echipa de securitate să verifice."

    if kind == "crowd_leaving":
        return (f"{poi.name}: publicul pleacă de {dev / 100 + 1:.1f} ori mai repede decât e normal în timpul unui set.",
                "Verifică spectacolul și sunetul cu managerul de scenă.")

    if kind == "evacuation":
        return (f"{poi.name}: {obs:.0f}% din public a plecat în ultimul minut.",
                "Trimite acum echipa de securitate și medicii și întrerupe spectacolul.")

    if kind == "overcrowding":
        msg = f"{poi.name}: ocupare {obs:.0f}% din capacitate ({info.get('count', 0)} din {poi.capacity})."
        return msg, "Încetinește accesul în zona scenei." if level < 3 else "Oprește accesul în zona scenei și deschide ieșirile suplimentare."

    return f"{poi.name}: {kind}", ""
