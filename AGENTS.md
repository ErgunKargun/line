# Satır: çalışma kuralları

İnsan ve yapay zekâ, bu depoda çalışan herkes için geçerlidir. Ürünün ne yaptığı `README.md`'de, nerede kaldığımız `PROGRESS.md`'de.

## İş akışı

1. `master`'dan bir dal aç. Bir dal tek bir işi yapar.
2. Hata düzeltiyorsan önce hatayı gösteren testi yaz; testin başarısız olduğunu gör, sonra düzelt.
3. En küçük yeterli değişikliği yap. İlgisiz düzenlemeyi ayrı commit'e koy.
4. `npm run check` temiz geçmeden işi bitmiş sayma.
5. Pull request aç. CI yeşil olmadan ve inceleme bulguları yanıtlanmadan birleştirme.
6. Davranış, izin veya veri akışı değiştiyse aynı dalda `README.md`, `PRIVACY.md`, `store/BASVURU.md` ve `PROGRESS.md`'yi güncelle.
7. Sürümü elle çıkarma: `master`'a her birleştirmeden sonra CI paketi GitHub Releases'a koyar ve son haneyi kendisi artırır. Art arda yapılan birleştirmeler tek sürümde çıkabilir. Yeni özellikte `package.json` sürümünün orta hanesini artır.

Testi atlama, gevşetme veya karantinaya alma. Bilinen bir eksik varsa `PROGRESS.md`'ye yaz.

## Değişmez güvenlik ve gizlilik kuralları

- API anahtarı yalnızca `chrome.storage.session` içinde durur ve yalnızca `https://openrouter.ai` adresine gider. İçerik betiğine, loga, yedeğe, CSV'ye, eşitlenen depolamaya veya pakete girmez.
- Sayfa adresi, kimlik bilgisi ve makale gövdesi kelime sorgusuna girmez.
- Yerel moddan harici servise kendiliğinden geçilmez. Ağ sonucu belirsizse ücretli istek yeniden gönderilmez.
- Makale metni kalıcı tutulmaz. Cümle saklama kapalıysa cümle ve çevresi de tutulmaz.
- Sayfadan gelen metin ve model yanıtı güvenilmezdir: HTML olarak basılmaz, sınırda `zod` ile doğrulanır.
- Uzaktan betik ve dinamik kod çalıştırılmaz. Yeni izin yalnızca kullanıcıya görünen bir özellik için istenir.
- Yalnızca güvenilir (`isTrusted`) kullanıcı olaylarına tepki verilir. Form alanı, düzenleyici, gizli öğe ve hassas site okunmaz.
- Testler gerçek hesap, anahtar, tarama verisi veya ücretli servis kullanmaz.

## Katmanlar

Sınırları `eslint.config.js` denetler. Yeni bir istisna gerekiyorsa önce buradaki tabloyu tartış.

| Klasör | İş | Kullanabileceği katmanlar |
|---|---|---|
| `src/core` | Saf kurallar ve tipler | `db` ve `providers` (`background`, `cards` ve arayüz yasak) |
| `src/data` | Paketteki küçük sözlük verisi | hiçbiri |
| `src/providers` | Sözlükler, Chrome çevirisi, OpenRouter | `core`, `data` |
| `src/db` | IndexedDB defteri | `core` |
| `src/cards` | Kayıttan kart ve soru üretme | `core`, `data`, `db`, `providers` |
| `src/background` | Service worker: izin, kayıt, özet | `core`, `data`, `db`, `providers`, `cards` |
| `src/content` | Sayfadaki okuyucu | `core`, `providers`, `ui` |
| `src/ui` | Ortak kart görünümü ve React kancaları | `core`, `db`, `background/settings-store` |
| `src/panel`, `src/options` | Ekranlar | hepsi; yazmalar `send()` ile worker'a gider |

Bağlamlar arası her ileti `src/messages.ts` içindeki şemadan geçer.

## Kod

- TypeScript `strict`. `any` ve gerekçesiz `!` kullanma; dış veriyi doğrula, `as` ile susturma.
- Bir fonksiyon tek iş yapar. Adı açıklıyorsa yorum yazma; yorum yalnızca **neden**i söyler.
- Aynı bilgi tek yerde durur. Tek kullanımlık soyutlama, ayar veya "ileride lazım olur" kodu ekleme.
- Hatalar sessizce yutulmaz: kullanıcıya anlamlı iletiye dönüşür ya da neden yutulduğu yazılır.
- Yeni bağımlılık eklemeden önce platformun ve mevcut kodun yetmediğini göster.
- Kod ve tanımlayıcılar İngilizce, arayüz metni `src/core/i18n` içinde Türkçe ve İngilizce, belgeler Türkçe.
- Test davranışı sınar, uygulama ayrıntısını değil. Saf mantık `tests/unit`, gerçek tarayıcı akışı `tests/e2e`.

## Komutlar

| Komut | İş |
|---|---|
| `npm run lint` | Kod kuralları ve katman sınırları |
| `npm run typecheck` | Tipler |
| `npm test` | Birim testleri |
| `npm run build` | Sözlükler ve eklenti (`.output/chrome-mv3`) |
| `npm run test:e2e` | Tarayıcı testleri (önce derleme gerekir) |
| `npm run check` | Hepsi |

Bağımsız inceleme için: `docs/REVIEW_PROMPT.md`.
