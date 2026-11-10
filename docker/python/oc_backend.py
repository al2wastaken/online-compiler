"""
Online Compiler için matplotlib "backend"i.

Ekransız Agg backend'inin aynısıdır; tek farkı plt.show() çağrıldığında açık
figürleri OUT_DIR/figure_N.png olarak kaydetmesidir. runner.py, MPLBACKEND ortam
değişkenini "module://oc_backend" yaparak bu modülü etkinleştirir.
"""
import os
import sys

from matplotlib.backend_bases import FigureManagerBase
from matplotlib.backends.backend_agg import FigureCanvasAgg

OUT_DIR = os.environ.get("OC_OUT_DIR", "/out")
MAX_FIGURES = 10              # en fazla kaç resim kaydedilir
MAX_PIXELS = 4000 * 4000      # tek bir resmin en fazla piksel sayısı
DEFAULT_DPI = 100

# Matplotlib'in bir backend modülünde aradığı isimler
FigureCanvas = FigureCanvasAgg
FigureManager = FigureManagerBase

_saved_count = 0
_limit_warned = False


def save_open_figures():
    """Açık tüm figürleri sırayla figure_N.png olarak kaydeder, sonra kapatır."""
    global _saved_count, _limit_warned
    import matplotlib.pyplot as plt

    for number in plt.get_fignums():
        if _saved_count >= MAX_FIGURES:
            if not _limit_warned:
                print(f"[uyarı] En fazla {MAX_FIGURES} grafik gösterilebilir, fazlası atlandı.",
                      file=sys.stderr)
                _limit_warned = True
            break

        figure = plt.figure(number)

        # Çok büyük figürler belleği doldurmasın: gerekirse dpi değerini düşür
        width_in, height_in = figure.get_size_inches()
        dpi = DEFAULT_DPI
        if width_in * height_in * dpi * dpi > MAX_PIXELS:
            dpi = max(10, int((MAX_PIXELS / (width_in * height_in)) ** 0.5))

        _saved_count += 1
        path = os.path.join(OUT_DIR, f"figure_{_saved_count}.png")
        try:
            figure.savefig(path, dpi=dpi, format="png", bbox_inches="tight")
        except Exception as ex:
            print(f"[uyarı] Grafik kaydedilemedi: {ex}", file=sys.stderr)

    plt.close("all")


def show(*args, **kwargs):
    """Kullanıcı plt.show() çağırdığında matplotlib bu fonksiyonu çağırır."""
    save_open_figures()
