# Python imajı için duman testi (smoke test).
# Hello World + numpy + pandas + matplotlib; sonunda iki grafik üretir.
import sys

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

print("Merhaba Dünya!")
print("Python", sys.version.split()[0])

a = np.arange(10)
print("numpy toplam:", a.sum(), "| ortalama:", a.mean())

df = pd.DataFrame({"x": a, "kare": a ** 2})
print(df.describe().loc[["mean", "max"]])

# 1. grafik plt.show() ile kaydedilir
plt.plot(df["x"], df["kare"], marker="o")
plt.title("y = x^2")
plt.show()

# 2. grafik show() çağrılmadan bırakılır; runner kod bitince kaydetmeli
plt.figure()
plt.bar(["a", "b", "c"], [3, 7, 5])
plt.title("Çubuk grafik")

print("SMOKE_OK")
