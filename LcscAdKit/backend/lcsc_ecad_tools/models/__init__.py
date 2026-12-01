import importlib
import os
from dataclasses import dataclass, field
from typing import List

_cur_dir = os.path.dirname(__file__)
for f in os.listdir(_cur_dir):
    if f.endswith('.pyd') or (f.endswith('.py') and f != '__init__.py'):
        modname = f.split('.')[0]
        try:
            mod = importlib.import_module(f'lcsc_ecad_tools.models.{modname}')
            for k in dir(mod):
                if not k.startswith('_'):
                    globals()[k] = getattr(mod, k)
        except Exception:
            pass

@dataclass
class RectIR:
    x: float
    y: float
    w: float
    h: float

if 'PinIR' not in globals():
    @dataclass
    class PinIR:
        number: str
        name: str
        x: float
        y: float
        rotation: float = 0.0
        electrical: str = "passive"
        visible_name: bool = True
        visible_number: bool = True

if 'TextIR' not in globals():
    @dataclass
    class TextIR:
        text: str
        x: float
        y: float
        role: str = "parameter"
