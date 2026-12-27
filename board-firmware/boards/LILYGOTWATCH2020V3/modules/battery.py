# battery.py - the battery of the LilyGO T-Watch 2020 V3, measured by its power chip (power.py).
import power


def voltage_mv():
    return power.battery_mv()


def voltage():
    """In volts; 0 without a battery."""
    return power.battery_mv() / 1000


def percent():
    return power.battery_percent()


def is_charging():
    return power.is_charging()
