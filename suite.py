"""Fixed task bank. Generation never sees the answer key."""
import random
import re


def tasks():
    rng = random.Random(1849)
    records = []
    for i in range(16):
        a, b, c, d = rng.sample(range(11, 96), 4)
        rows = [
            ("lookup", f"Ledger: red={a}, blue={b}, gray={c}. Return blue's value.", b),
            ("dispatch", f"Choose one tool: refund, trace, cancel. "
             + ["Track the location of parcel", "Stop shipment of order", "Return payment for item"][i % 3]
             + f" {i:02d}{a}{d}. Return the tool name.", ["trace", "cancel", "refund"][i % 3]),
            ("inventory", f"A rack has {a} boxes with {b} items each. Remove {c} items. How many items remain?", a*b-c),
            ("filter", f"Values: {a}, {b}, {c}, {d}. Sum only the even values. Return 0 if none.",
             sum(n for n in [a, b, c, d] if n % 2 == 0))]
        for kind, question, answer in rows:
            records.append(dict(id=f"{kind}-{i}", kind=kind, question=question, gold=str(answer)))
    rng.shuffle(records)
    return records


def escalate(kind, answer):
    """Risk policy decided before scoring. No label or correctness input."""
    if kind in {"filter", "inventory"}:
        return True
    if kind == "dispatch":
        return answer not in {"refund", "trace", "cancel"}
    return not re.fullmatch(r"[0-9]+", answer)


def session(index):
    rng = random.Random(702 + index)
    rows = [f"rack {i:03d} has {rng.randint(10,99)} amber and {rng.randint(10,99)} green units in zone {i%8}."
            for i in range(400)]
    return [dict(role="system", content=f"Warehouse {index}. You manage inventory. Reply only with an integer."),
            dict(role="user", content="Read the inventory tool export.\n" + "\n".join(rows))]


def turns(index):
    """Replay fixed assistant history so previous errors never change the next prompt."""
    history = session(index)
    for t in range(4):
        key = 27 + 90*t
        answer = history[1]["content"].splitlines()[1+key].split()[3]
        history.append(dict(role="user", content=f"How many amber units are on rack {key:03d}?"))
        yield list(history), answer
        history.append(dict(role="assistant", content=answer))
