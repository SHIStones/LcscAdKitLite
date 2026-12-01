import importlib
import os

_cur_dir = os.path.dirname(__file__)
for f in os.listdir(_cur_dir):
    if f.endswith('.pyd') or (f.endswith('.py') and f != '__init__.py'):
        modname = f.split('.')[0]
        try:
            mod = importlib.import_module(f'lcsc_ecad_tools.ole.{modname}')
            for k in dir(mod):
                if not k.startswith('_'):
                    globals()[k] = getattr(mod, k)
        except Exception:
            pass
