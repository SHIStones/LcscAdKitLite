"""符号布局:网格化与宽度变体(100 mil/步)。

规则(与文档化的布局约定一致):
- 布局网格 SYMBOL_GRID_MM = 2.54(100 mil);引脚端点必须落网格。
- 宽度变体:符号体宽度按 100 mil 步进扩展(needed_width 向上取整)。
- 引脚名避让:按最长名称计算体宽(_required_body_width)。
"""
import math

SYMBOL_GRID_MM = 2.54
MIL = 0.0254


def snap(value_mm, grid=SYMBOL_GRID_MM):
    return round(value_mm / grid) * grid


def _name_width_mm(name, char_width_mil=40):
    """按字符数估算引脚名宽度(mil→mm)。"""
    return max(len(name or ""), 1) * char_width_mil * MIL


def required_body_width_mm(pins, min_width_mm=5.08):
    """体宽 = 两侧引脚名所需宽度 + 余量。"""
    left = 0.0
    right = 0.0
    for p in pins:
        w = _name_width_mm(p.name)
        if p.x < 0:
            left = max(left, w)
        else:
            right = max(right, w)
    return max(min_width_mm, snap(left + right + 2 * SYMBOL_GRID_MM))


def width_variants(base_width_mm, steps=4):
    """生成宽度变体序列:[base, base+100mil, base+200mil, …]。"""
    out = []
    for i in range(steps):
        out.append(snap(base_width_mm + i * 100 * MIL))
    return out


def needed_width(unit, width_steps=0):
    base = required_body_width_mm(unit.pins)
    variants = width_variants(base)
    idx = max(0, min(width_steps, len(variants) - 1))
    return variants[idx]


def spread_grid_rows(count, spacing=SYMBOL_GRID_MM):
    """多单元/多行元素的行距展开。"""
    return [i * spacing for i in range(math.ceil(count))]
