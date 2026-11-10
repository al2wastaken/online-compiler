"""
Online Compiler - Python sarmalayıcı (runner)

Kullanım:  python /opt/runner/runner.py /code/main.py

Görevleri:
  1. Build sırasında hazırlanan matplotlib önbelleğini yazılabilir /tmp altına kopyalar
     (ilk grafik çizimi yavaş olmasın).
  2. plt.show() çağrısını oc_backend modülü üzerinden yakalar (figürler PNG olarak kaydedilir).
  3. Kullanıcı kodunu "__main__" olarak çalıştırır.
  4. Kod bitince (hata ile bitse bile) açık kalan figürleri /out/figure_N.png olarak kaydeder.
"""
import os
import runpy
import shutil
import sys
import traceback

RUNNER_DIR = os.path.dirname(os.path.abspath(__file__))
MPL_CACHE_SOURCE = os.environ.get("OC_MPL_CACHE", "/opt/mplcache")


def prepare_matplotlib():
    """Matplotlib önbelleğini kopyalar ve plt.show() yakalayan backend'i seçer."""
    config_dir = os.environ.get("MPLCONFIGDIR", "/tmp/matplotlib")
    if os.path.isdir(MPL_CACHE_SOURCE) and not os.path.exists(config_dir):
        try:
            shutil.copytree(MPL_CACHE_SOURCE, config_dir)
        except OSError:
            pass  # önbellek kopyalanamazsa matplotlib kendisi oluşturur (sadece yavaş olur)
    os.environ["MPLCONFIGDIR"] = config_dir
    os.environ["MPLBACKEND"] = "module://oc_backend"


def exit_code_from(code):
    """sys.exit(...) değerini Python'un yaptığı gibi çıkış koduna çevirir."""
    if code is None:
        return 0
    if isinstance(code, int):
        return code
    print(code, file=sys.stderr)  # sys.exit("mesaj") -> mesaj stderr'e, kod 1
    return 1


def print_user_traceback(user_path):
    """Hata izini yazdırır; runner'a ait satırları atlayıp kullanıcının dosyasından başlatır."""
    exc_type, exc, tb = sys.exc_info()
    while tb is not None and tb.tb_frame.f_code.co_filename != user_path:
        tb = tb.tb_next
    try:
        traceback.print_exception(exc_type, exc, tb)
        if exc_type is EOFError:
            print("[ipucu] Program girdi (stdin) bekliyordu ama yeterli girdi verilmedi. "
                  "Girdiyi 'stdin' kutusuna yazabilirsiniz.", file=sys.stderr)
    except Exception:
        print(f"{exc_type.__name__}: {exc}", file=sys.stderr)


def save_figures():
    """Kullanıcı kodu matplotlib kullandıysa açık kalan figürleri kaydeder."""
    if "matplotlib.pyplot" not in sys.modules:
        return  # matplotlib hiç yüklenmediyse boşuna yükleme (zaman kaybı)
    try:
        import oc_backend
        oc_backend.save_open_figures()
    except Exception as ex:
        print(f"[uyarı] Grafikler kaydedilemedi: {ex}", file=sys.stderr)


def main():
    if len(sys.argv) < 2:
        print("Kullanım: python runner.py <kod_dosyası>", file=sys.stderr)
        return 2

    user_path = os.path.abspath(sys.argv[1])
    prepare_matplotlib()

    # Kullanıcı kodu doğrudan "python main.py" ile çalışıyormuş gibi görünsün
    sys.argv = [user_path] + sys.argv[2:]
    sys.path[0] = os.path.dirname(user_path)
    sys.path.append(RUNNER_DIR)  # oc_backend modülü bulunabilsin

    exit_code = 0
    try:
        runpy.run_path(user_path, run_name="__main__")
    except SystemExit as ex:
        exit_code = exit_code_from(ex.code)
    except BaseException:
        print_user_traceback(user_path)
        exit_code = 1

    save_figures()
    sys.stdout.flush()
    sys.stderr.flush()
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
