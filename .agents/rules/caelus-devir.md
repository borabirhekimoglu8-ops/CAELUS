---
trigger: always_on
description: CAELUS'ta bir işe başlamadan önce işin kimde olduğuna bakma ve devir kuralı.
---

# CAELUS — İş sahipliği ve devir

Aynı depoda Claude ve Gemini çalışır. Bir işin kimde olduğu tek yerde yazar:

```bash
node scripts/devir/devir.mjs durum
```

1. `calisiliyor` olan iş başkasındadır; ona, dalına ve PR'ına dokunma. `pr` ve `bitti` olan işi yeniden yapma.
2. Elle açılmış bir Antigravity oturumunda işi önce al: `node scripts/devir/devir.mjs al <iş> --kim gemini --oturum <ad>`. Komut 3 ile çıkarsa başka iş seç. Bitince `birak <iş> --kim gemini --oturum <ad> --sonuc pr --pr <no>`.
3. Devir modülünün başlattığı Gemini komut çalıştırmaz; bu adımları modül yapar.
4. Gemini PR birleştirmez.
5. Kayıt herkese açıktır: anahtar, belirteç, parola, kişi adı ve e-posta yazılmaz.

Anlatım: `docs/devir.md`.
