# İlerleme

Yeni oturum buradan başlar. Son güncelleme: 25 Aralık 2026.

**İlk eksik adım:** README'deki "Elle doğrulanacaklar" listesinin gerçek Chrome'da denenmesi. Kodda bilinen eksik P0 veya P1 maddesi yok.

## Durum

| Aşama | Durum |
|---|---|
| İlk çalışan akış | Tamam |
| P0: okuma, defter, ayarlar, yedek, sağlayıcılar | Tamam |
| P1: Hatırlıyor musun? | Tamam |
| P1: Özet | Tamam (yalnızca sahte sunucuyla denendi) |

## Son test sonuçları (sürüm 0.1.0)

Hepsi Linux'ta, Chromium 159 ve Node 22 ile çalıştı.

| Paket | Sonuç |
|---|---|
| Tip denetimi | Temiz |
| Birim (`npm test`) | 106 / 106 |
| Tarayıcı: ilk akış, kabul senaryoları | 21 / 21 |
| Tarayıcı: tekrar ve özet | 4 / 4 |
| Tarayıcı: izin ve gerçek yan panel | 2 / 2 |
| Tarayıcı: performans | 1 / 1 |
| Ekran görüntüleri (açık/koyu, 320 ve 440 px) | Yatay taşma yok |

20.000 kelimelik sayfa ve 5.000 kayıtla ölçüm:

| Ölçü (p95) | Sonuç | Hedef |
|---|---|---|
| Çift tıktan ilk görsel yanıta | 14,6 ms | 100 ms |
| Yerel kart | 30,1 ms | 150 ms |
| Üzerine gelince kart (250 ms bekleme hariç) | 8,6 ms | 150 ms |
| Defterde arama (tek ölçüm) | 33,4 ms | yok |

## Nasıl doğrulandı?

- **Gerçek yan panel:** testte araç çubuğu tıklandı, `activeTab` izni alındı ve Chrome'un açtığı gerçek panel sayfası bulundu. Panelin içeriği aynı sayfa ayrı sekmede açılarak sınandı.
- **Test derlemesi:** testler paketin geçici bir kopyasına `127.0.0.1` ve `openrouter.ai` izni ekler. İzin testi değişmemiş manifestle çalışır. Dağıtım paketinde bu izinler yoktur.
- **OpenRouter:** yanıtlar yerel sahte sunucudandır.
- **Site izninin geri alınması:** sahte Chrome API'siyle birim testinde sınandı.

## Bu ortamda doğrulanamayanlar

- Chrome'un site izni penceresi ve iznin gerçek tarayıcıda kaldırılması
- Klavye kısayollarının ve sağ tık menüsünün Chrome tarafından tetiklenmesi (komutların kendisi sınandı)
- Dil paketi indirme, gerçek Chrome çevirisi ve dil algılama modeli
- Gerçek OpenRouter çağrısı, çeviri ve özet kalitesi, gerçek ücret
- Windows ve macOS

## Kararlar

- WordNet 3.1 `wordnet-db` paketinden alınır; genel İngilizce–Türkçe sözlük eklenmedi.
- Yerel özet zinciri eklenmedi; gerekçe README'de.
- Anahtar yalnızca oturumluk saklanır.
- Yarım kalan ücretli istek kendiliğinden tekrarlanmaz; kart "belirsiz" der, kullanıcı yeniden ister.

## Kod haritası

| Klasör | İçerik |
|---|---|
| `src/core` | Saf mantık: dil, tekrar aralıkları, sorular, özet planı ve denetimi, yedek |
| `src/background` | Yazma işleri, izinler, özetleyici |
| `src/content` | Sayfadaki seçim, işaret, kart, metin çıkarma |
| `src/panel`, `src/options` | React arayüzleri |
| `src/providers` | Teknik sözlük, WordNet, Chrome AI, OpenRouter |
| `tests` | `unit`, `e2e` |
