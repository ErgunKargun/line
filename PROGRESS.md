# İlerleme

Yeni oturum buradan başlar. Son güncelleme: 1 Ocak 2027.

**İlk eksik adım:** eşitlemeyi yayındaki sunucuyla iki cihazda denemek (not yazma, düzenleme, silme, kaldırıp yeniden kurma). Gerçek Google hesabıyla giriş, üyelik ve ilk eşitleme çalıştı. Sonraki: satışı açmadan önce üyelikle özeti en az on Türkçe yazıda ve satın almayı Paddle'ın deneme ortamında baştan sona denemek (`line-server` README, *Ödeme*), sonra mağaza başvurusu (`store/BASVURU.md`). Ondan önce README'deki "Elle doğrulanacaklar" listesi gerçek Chrome'da denenmeli. Kodda bilinen eksik P0 veya P1 maddesi yok.

Yan panel ve ayarlar aynı tema seçimini kullanıyor; seçici ayarların menüsünde, her bölümde görünür. Ayarlardaki açıklamalar “i” simgesinin balonunda. Mağaza yayımlandığında sunucuda `STORE_EXTENSION_ID` ve `EXTENSION_IDS` kontrol edilmeli.

Bulut testinde `tests/e2e/performance.spec.ts:40` ilk üzerine gelme adımında tek kart olayı beklerken birden fazla olay kaydedildi. Aynı durum tasarım değişikliklerinden önceki sürümde de görüldü. Süre eşikleri bu koşuda doğrulanamadı.

## Durum

| Aşama | Durum |
|---|---|
| İlk çalışan akış | Tamam |
| P0: okuma, defter, ayarlar, yedek, sağlayıcılar | Tamam |
| P1: Hatırlıyor musun? | Tamam |
| P1: Özet (yazının tamamı) | Tamam (yalnızca sahte sunucuyla denendi) |
| 0.2.0: her tür metin için genel sözlük | Tamam |
| Kod kuralları (ESLint), katman sınırları, CI, bağımsız inceleme prompt'u | Tamam; inceleme henüz yapılmadı |
| `master`'a her birleştirmede otomatik sürüm (GitHub Releases) | Çalışıyor |
| Lisans: kod AGPL-3.0, sözlük CC BY-SA 4.0 | Tamam |
| 0.4.0: Google ile giriş ve cihazlar arası eşitleme | Yazıldı; gerçek hesapla giriş çalıştı, iki cihaz denemesi bekliyor |
| 0.5.0: "Satır arası" arayüzü (kart, panel, işaretler, ayarlar, simge) | Tamam |
| 0.6.0: sekiz yapay zekâ sağlayıcısı, kendi anahtarınla | Tamam (yalnızca sahte sunucuyla denendi) |
| 0.7.0: yazılırken görünen özet, dil seçimi | Tamam (yalnızca sahte sunucuyla denendi) |
| 0.8.0: üyelik düğmesi ve üyelikle özet | Tamam (yalnızca sahte sunucuyla denendi); satış sunucuda kapalı |
| 0.9.0: yerel özetin modelini indirmeden önce onay, alanı geri alma adımları, kapalıyken panelde öneri | Tamam (yalnızca sahte API ile denendi) |
| Mağaza metinleri, görseller, gizlilik politikası | Hazır, gönderilmedi |

## Son test sonuçları (sürüm 0.9.0)

Hepsi Linux'ta, Chromium 159 ve Node 22 ile çalıştı.

| Paket | Sonuç |
|---|---|
| Kod kuralları (`npm run lint`) ve tip denetimi | Temiz |
| Birim (`npm test`) | 269 / 269 |
| Tarayıcı: ilk akış, kabul senaryoları | 27 / 27 |
| Tarayıcı: genel metin, tekrar ve özet | 20 / 20 |
| Tarayıcı: izin ve gerçek yan panel | 2 / 2 |
| Tarayıcı: giriş ve eşitleme | 1 / 1 |
| Tarayıcı: performans | 1 / 1 |
| Ekran görüntüleri (açık/koyu; panel 320 ve 440 px, ayarlar 360 ve 1100 px) | Yatay taşma yok |

20.000 kelimelik sayfa ve 5.000 kayıtla ölçüm:

| Ölçü (p95) | Sonuç | Hedef |
|---|---|---|
| Çift tıktan ilk görsel yanıta | 14,5 ms | 100 ms |
| Yerel kart | 39,0 ms | 150 ms |
| Üzerine gelince kart (250 ms bekleme hariç) | 10,9 ms | 150 ms |
| Defterde arama (tek ölçüm) | 41,2 ms | yok |

## Nasıl doğrulandı?

- **Gerçek yan panel:** testte araç çubuğu tıklandı, `activeTab` izni alındı ve Chrome'un açtığı gerçek panel sayfası bulundu. Panelin içeriği aynı sayfa ayrı sekmede açılarak sınandı.
- **Test derlemesi:** testler paketin geçici bir kopyasına `127.0.0.1` ve `openrouter.ai` izni, ikinci sağlayıcı testi için `api.anthropic.com` izni ekler; giriş testi için sunucu adresi ve `identity` de eklenir. İzin testi değişmemiş manifestle çalışır. Dağıtım paketinde bu izinler yoktur.
- **Yapay zekâ sağlayıcıları:** yanıtlar yerel sahte sunucudandır. İstek biçimleri sağlayıcıların belgelerinden alındı.
- **Eşitleme ve üyelik:** birim ve tarayıcı testleri sahte sunucu kullanır. Sunucunun gerçek adresi testte bu bilgisayara yönlendirilir; istek dışarı çıkmaz. Aynı iki cihaz akışı bir kez `line-server` kodunun kendisine karşı da çalıştırıldı (230 kelime, eşzamanlı düzenleme, silme).
- **Site izninin geri alınması:** sahte Chrome API'siyle birim testinde sınandı.

## Bu ortamda doğrulanamayanlar

- Chrome'un site izni penceresi ve iznin gerçek tarayıcıda kaldırılması
- Klavye kısayollarının ve sağ tık menüsünün Chrome tarafından tetiklenmesi (komutların kendisi sınandı)
- Dil paketi indirme, gerçek Chrome çevirisi ve dil algılama modeli
- Chrome'un yerel özet modeli: indirme, desteklenen diller ve özet kalitesi (testler sahte API kullanır). İndirme yarıda bırakılınca Chrome'un ne yaptığı ve modelin Chrome ayarından silinmesi de denenmedi
- Hiçbir sağlayıcıya gerçek çağrı: anahtarın kabulü, istek biçimi, çeviri ve özet kalitesi, gerçek ücret
- Yayındaki sunucuyla iki cihaz arasında eşitleme
- Üyelikle gerçek özet ve gerçek satın alma: Cloudflare modelinin Türkçe kalitesi, Paddle penceresi, üyeliğin ödemeden sonra açılması
- CI, eşitleme tarayıcı testini (`account.spec.ts`) çalıştırmaz; yerelde `npm run check` çalıştırır
- Windows ve macOS

## Kararlar

- Tasarım yönünü kullanıcı beş çizilmiş seçenek arasından seçti: karşılık her yerde kelimenin altında durur. Kurallar `DESIGN.md`'de.
- Yazı tipi pakettedir ve sayfadaki karta bayt olarak verilir; böylece sayfanın yazı tipi yasağı kartı etkilemez ve paket dosyası sayfalara açılmaz. Yüklenemezse sistem yazı tipi kalır.
- Uzun anlam açıklamaları sayfadaki kartta düğmenin ipucundadır, panelde açık yazılır.
- Kapalı ayar bölümleri sayfada `hidden="until-found"` ile durur; tarayıcının kendi araması onları bulup açar.
- WordNet 3.1 `wordnet-db` paketinden alınır.
- Genel sözlük `@langle/en-tr` paketinin sabitlenmiş sürümünden derlenir (yalnızca veri, CC BY-SA 4.0). FreeDict elendi: veri kalitesi düşük ve GPL.
- Teknik anlam yalnızca cümlede kanıt varsa öne geçer.
- Yerel özet ayrı ve kapalı bir seçenektir: yazının dilinde, kaynağa bağlanmadan, saklanmadan. Yapay zekâ sağlayıcısına kendiliğinden geçmez. Kapalıyken bilgisayar uygunsa panel bunu söyler ve açma düğmesini gösterir.
- Yerel özetin modeli kullanıcı onaylamadan indirilmez. Eklenti modeli silemediği için, vazgeçince Chrome'un ayarına götürür.
- Anahtarlar yalnızca oturumluk saklanır.
- Sağlayıcı değişince özellik, yeni adrese daha önce izin verilmediyse kapanır; kullanıcı yeniden açar.
- OpenRouter dışında ücret bildirilmediği için fiyatı bilinmeyen modele istek gitmez; yoksa aylık bütçe çalışmaz.
- Modelin düşünme ayarını reddettiği istek (400, 404, 422) hiç çalışmadığı için daha az ayarla yeniden gönderilir. Başka hiçbir istek kendiliğinden tekrarlanmaz.
- Özet JSON değil satır satır metin olarak istenir; böylece yazılırken okunabilir. Paragraflar kısa numaralarla gider, bu da token harcamasını azaltır.
- Yazı bölünmeden tek istekte gider: birleştirme isteği ücreti artırıyor ve akışı engelliyordu.
- Yarıda kesilen özet gösterilir ama önbelleğe alınmaz; tüketimi gelen metinden tahmin edilip bütçeye yazılır.
- Kayıtlardaki `openrouter` kaynağı bütün sağlayıcıları anlatır; eski sürümler ve yedekler bu değeri tanıdığı için değişmedi.
- İnceleme döngüsü (`review-gate.yml`): Codex inceler, `agent-workflow` birleştirir. Tanımadığı yanıtta birleştirmez, bekler.
- Eşitleme, her kelimenin son eşitlenen halinin özetini, notunu ve anlam seçimlerini tutar; farkı ve hangi yanın neyi değiştirdiğini bundan bulur; yazma yollarının hiçbiri eşitlemeyi bilmek zorunda değildir.
- Cümle ve adreslerin eşitlenmesi ayrı ve kapalı bir seçenektir; her cihazda ayrı seçilir.
- Sunucu girişi yalnızca `line-server` ayarındaki `EXTENSION_IDS` listesinde olan eklentilerden kabul eder. Paketlenmemiş eklentinin kimliği klasör yolundan üretilir; mağaza kimliği belli olunca listeye eklenmeli.
- `identity` izni kurulumda değil, giriş düğmesine basınca istenir.
- Özeti kimin hazırlayacağını kullanıcı seçer. Anahtarını önceden kurmuş olanda *Kendi anahtarım* seçili gelir; başka kimsede hazır seçim yoktur. Yedekteki ayarlar bu seçimi değiştirmez.
- Üyelikle özet bütçeye ve istek sayısına yazılmaz; sınırını sunucu tutar. Önbellekte kendi anahtarınla hazırlanan özetle karışmaz.
- Üyelik sayfası tek kullanımlık kodla açılır; oturum belirteci adrese girmez.
- Yarım kalan ücretli istek kendiliğinden tekrarlanmaz; kart "belirsiz" der, kullanıcı yeniden ister.

## Kod haritası

| Klasör | İçerik |
|---|---|
| `src/core` | Saf mantık: dil, tekrar aralıkları, sorular, özet planı ve denetimi, yedek |
| `src/background` | Yazma işleri, izinler, özetleyici |
| `src/content` | Sayfadaki seçim, işaret, kart, metin çıkarma |
| `src/panel`, `src/options` | React arayüzleri |
| `src/ui` | Ortak kart, renkler, yazı tipi, simgeler |
| `src/providers` | Sözlük, teknik sözlük, WordNet, Chrome AI, yapay zekâ sağlayıcıları (`chat.ts`) |
| `tests` | `unit`, `e2e` |
| `store` | Mağaza metinleri ve görselleri |
