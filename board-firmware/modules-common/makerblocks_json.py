# makerblocks_json.py - JSON for blocks. Objects and lists are Python's, so a list from JSON is an array for the Arrays
# blocks. A place in them is written as a path: "weather[1].temp", names with dots between and positions in brackets,
# counted from 1.
import json

_error = ""


def error():
    """Why the last text was no JSON; "" when it was."""
    return _error


def parse(text):
    """The value a JSON text stands for, None when it is no JSON."""
    global _error
    try:
        _error = ""
        return json.loads(str(text))
    except (ValueError, TypeError):
        _error = "this is not JSON: " + str(text)[:40]
        return None


def _steps(path):
    out = []
    for name in str(path).strip().split("."):
        name = name.strip()
        while "[" in name:
            before, _, rest = name.partition("[")
            if before:
                out.append(before)
            position, _, name = rest.partition("]")
            position = position.strip()
            out.append(int(position) if position.lstrip("-").isdigit() else position.strip("'\""))
        if name:
            out.append(name)
    return out


def _step(value, step):
    """One step into a value; KeyError when there is nothing."""
    if isinstance(value, dict):
        if step in value:
            return value[step]
        return value[str(step)]
    if isinstance(value, (list, tuple)):
        n = int(step)  # "1" works too: "list.1"
        if 1 <= n <= len(value):
            return value[n - 1]
    raise KeyError(step)


def get(value, path="", missing=""):
    """What is at a path, missing when there is nothing. true and false are the blocks' True and False, null is ""."""
    try:
        for step in _steps(path):
            value = _step(value, step)
    except (KeyError, ValueError, TypeError):
        return missing
    return missing if value is None else value


def array(value, path=""):
    """The list at a path; the names of an object; [] when there is neither."""
    found = get(value, path, None)
    if isinstance(found, (list, tuple)):
        return found
    if isinstance(found, dict):
        return list(found)
    return []


def has(value, path):
    return get(value, path, _error_marker) is not _error_marker


_error_marker = object()


def put(value, path, new):
    """Put a value at a path of an object or list, making the objects on the way. A position one past the end of a list
    adds to it."""
    steps = _steps(path)
    if not steps:
        raise ValueError("put it where? The path is empty")
    for i, step in enumerate(steps[:-1]):
        try:
            value = _step(value, step)
        except KeyError:
            value = _put(value, step, [] if isinstance(steps[i + 1], int) else {})
    _put(value, steps[-1], new)


def _put(value, step, new):
    if isinstance(value, dict):
        value[str(step)] = new
    elif isinstance(value, list):
        n = int(step)
        if n == len(value) + 1:
            value.append(new)
        elif 1 <= n <= len(value):
            value[n - 1] = new
        else:
            raise ValueError("the list has %d entries: no place %d" % (len(value), n))
    else:
        raise TypeError("only an object or a list has places")
    return new


def text(value):
    """A value as JSON text."""
    return json.dumps(value)
