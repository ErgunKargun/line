# Satır

İnternette okurken kelimeye çift tıkla; anlamı bu cümleye göre gör, defterine eklensin, kaybolmasın.

Satır bağımsız bir Chrome eklentisidir (Manifest V3, Chrome 138+). Hesabı ve sunucusu yoktur. Defter yalnızca bu cihazda, eklentinin kendi IndexedDB alanında durur.

## Kurulum

### Hazır paketle

1. `release/satir-0.1.0-chrome.zip` dosyasını kalıcı bir klasöre aç.
2. Chrome'da `chrome://extensions` adresine git, sağ üstten **Geliştirici modu**'nu aç.
3. **Paketlenmemiş öğe yükle**'ye bas ve açtığın klasörü seç.
4. Araç çubuğundaki yapboz simgesinden Satır'ı sabitle.

Klasörü silersen veya taşırsan eklenti çalışmaz. **Eklentiyi kaldırmak defteri de siler**; önce Ayarlar → *JSON yedeği indir*.

### Kaynaktan

Node.js 22.12 veya üstü gerekir.

```bash
npm ci
```

```bash
npm run build
```

Yüklenecek klasör: `.output/chrome-mv3`. Dağıtım ZIP'i için `npm run zip` (çıktı `.output/` içinde).

## İlk deneme

Yerel örnek sayfaları aç:

```bash
npm run demo
```

1. `http://127.0.0.1:4173` adresine git.
2. Araç çubuğundaki **Satır** simgesine bas. Yan panel açılır ve eklenti yalnızca bu sekmede başlar.
3. İlk paragraftaki **jitter** kelimesine çift tıkla. Kart çıkar; kelime panele eklenir.
4. **Escape** ile kapat, fareyi kelimenin üzerinde beklet: aynı kart ağa çıkmadan yeniden gelir.
5. Üstteki *Network jitter* bağlantısına git, simgeye yeniden bas ve oradaki *jitter*'a çift tıkla: bu kez ağdaki anlamı görünür.
6. İki ila sekiz kelime seçersen **İfadeyi ekle** düğmesi çıkar. Örnek: *at least once*.

Kendi okuduğun yazılarda da aynı simgeye basman yeterli. Hep açık kalmasını istediğin sitede paneldeki **Bu sitede hep açık**'ı kullan; Chrome ayrıca izin sorar.

| Kısayol | İş |
|---|---|
| `Alt+Shift+S` | Bu sekmede başlat, paneli aç |
| `Alt+Shift+K` | Seçimi ekle |
| `Alt+Shift+N` | Sayfadaki sıradaki işaretli kelimeye git |
| `Escape` | Kartı kapat |

Kısayollar `chrome://extensions/shortcuts` sayfasından değişir. Seçime sağ tıklayıp menüden de ekleyebilirsin.

## Neyi, nereden buluyor?

Sıra hep aynıdır: defter → teknik sözlük → WordNet → (açtıysan) Chrome çevirisi veya OpenRouter.

| Kaynak | Kapsam | Ağ |
|---|---|---|
| **Teknik sözlük** | 73 İngilizce ↔ Türkçe terim: eşzamanlılık, ağ, veritabanı, dağıtık sistemler, API. Genel sözlük değildir. | Yok |
| **WordNet 3.1** | 147.145 İngilizce kelimenin İngilizce tanımı. Türkçe karşılık vermez; anlamı cümleye göre seçmez, bu yüzden "birden çok anlamı olabilir" der. | Yok |
| **Chrome çevirisi** | Cihaz üzerinde çeviri. Dil paketi Ayarlar'dan bir kez indirilir. Panel veya ayarlar sayfası açıkken çalışır; Chrome arka planda izin vermez. | Yalnızca paket indirme |
| **OpenRouter** | İsteğe bağlı. Cümleye göre çeviri, tanım ve özet. Kendi anahtarın ve ücretin. | Var |

WordNet, Princeton University'nin izin veren lisansıyla dağıtılır; lisans pakettedir (`wordnet/LICENSE.txt`). Sözlükler `wordnet-db` npm paketinden derleme sırasında üretilir. Açık bir Türkçe–İngilizce genel sözlük eklenmedi.

### OpenRouter'ı açmak

Ayarlar → *OpenRouter* → aç, anahtarını gir, *Model listesini getir*, kelime ve özet modelini ayrı seç. Anahtar yalnızca oturum boyunca `chrome.storage.session` içinde durur; Chrome'u kapatınca yeniden girersin. Aylık bütçe ve günlük istek sınırı bu cihazda hesaplanır. Kesin sınır için OpenRouter'da anahtarın kendisine limit koy.

## Tekrar

**Tekrar** sekmesi yazı sonunda en fazla beş kelime sorar: önce zor işaretlediklerin, sonra o yazıda en çok seçtiklerin. Kelime kendi cümlesinde boş bırakılır; istersen önce İngilizce tanım, sonra Türkçe karşılık ipucu olarak açılır.

| Yanıt | Sonraki tekrar |
|---|---|
| Bildim | Bir üst basamak: 1, 3, 7, 16, 35, 90 gün |
| Zorlandım | Basamak değişmez, süre yarıya iner (en az 1 gün) |
| Bilemedim | 10 dakika sonra, baştan |

Karta bakmak yanıt sayılmaz.

## Özet

**Özet** sekmesi OpenRouter ister ve yalnızca düğmeye basınca çalışır. Önce gönderilecek metni, istek sayısını, modeli ve tahmini tüketimi gösterir. Her madde kaynak paragrafa bağlıdır; yazıda olmayan bir paragrafa atıf yapan yanıt reddedilir. Sayı veya olumsuzluk iki dilde uyuşmazsa madde işaretlenir. Bu denetim basit bir ön kontroldür, çevirinin doğru olduğunu kanıtlamaz. Aynı yazı, dil çifti ve model için ikinci kez istek gitmez.

**Yerel özet neden yok?** Chrome'un yerel özetleyicisi paragraf kimliği döndürmüyor; maddeyi kaynağa bağlayamayız. Üzerine yerel çeviri eklemek sayı ve olumsuzluk hatalarını da biriktirir. Yerel genel model ise Türkçe çıktıyı desteklemiyor. Bu yüzden yerel zincir eklenmedi.

## İzinler

| İzin | Neden | Ne zaman |
|---|---|---|
| `activeTab` | Simgeye bastığın sekmeyi okumak | Yalnızca sen basınca; o sayfadan ayrılınca biter |
| `scripting` | Okuma betiğini o sekmeye koymak | Sekme veya site izni varken |
| `storage` | Ayarlar; oturumluk anahtar | Her zaman |
| `sidePanel` | Yan panel | Her zaman |
| `contextMenus` | Sağ tık menüsünde seçimi eklemek | Her zaman |
| Site erişimi (isteğe bağlı) | "Bu sitede hep açık" | Yalnızca onayladığın site |
| `openrouter.ai` (isteğe bağlı) | Çeviri ve özet | Yalnızca OpenRouter'ı açınca |

Parola ve form alanları, düzenleyiciler, kod blokları, gizli öğeler ile posta, ödeme ve hesap siteleri okunmaz. "Hiç çalışmasın" listesi her izinden önce gelir.

## Veri akışı

| Veri | Durduğu yer | Dışarı çıkar mı? |
|---|---|---|
| Kelime, anlam, not, tekrar tarihi | Bu cihaz | Hayır. Yalnızca sen dışa aktarırsan |
| Kaynak cümle ve çevresi | Bu cihaz; ayardan kapatılabilir | OpenRouter açıksa ve cümle gönderimi açıksa seçimin geçtiği kısaltılmış tek cümle |
| Sayfa adresi ve başlığı | Bu cihaz | Hayır |
| Makale metni | Kalıcı tutulmaz | Yalnızca özet için, önizleyip onayladığında |
| API anahtarı | Oturum belleği | Yalnızca `openrouter.ai`; yedeğe ve CSV'ye girmez |
| Özetler | Bu cihazda önbellek | Hayır |

OpenRouter istekleri varsayılan olarak veri toplamayan sağlayıcılarla sınırlanır. Yerel moddan kendiliğinden harici servise geçilmez.

## Testler

```bash
npm run check
```

Bu komut tip denetimini, birim testlerini, derlemeyi ve tarayıcı testlerini çalıştırır. Tarayıcı testleri için bir kez `npx playwright install chromium` gerekir. OpenRouter yanıtları yerel bir sahte sunucudan gelir; ücretli çağrı yapılmaz. Son sonuçlar: [PROGRESS.md](PROGRESS.md).

## Elle doğrulanacaklar

Otomasyon Chrome'un kendi izin pencerelerine basamaz. Kurulumdan sonra bir kez dene:

1. Bir blog yazısında simgeye bas, panelde **Bu sitede hep açık**'ı seç, Chrome'un penceresinde izin ver. Sayfayı yenile: Satır kendiliğinden açılmalı.
2. Ayarlar → *Hep açık olduğu siteler* → **Kaldır**. Açık sayfadaki işaretler kaybolmalı; yenileyince Satır başlamamalı.
3. Bir ifade seçip `Alt+Shift+K`'ye bas, sonra başka bir ifadede sağ tık menüsünü dene.
4. Ayarlar → *Çeviri yönleri* → **İndir**. Paket inince sözlükte olmayan bir kelimenin Türkçe karşılığı panel açıkken gelmeli.
5. OpenRouter kullanacaksan kendi anahtarınla bir kelime ve kısa bir özet dene.

## Bilinen sınırlar

- Yalnızca İngilizce ↔ Türkçe yerel olarak hazırdır. Diğer diller Chrome dil paketi veya OpenRouter ister.
- PDF görüntüleyici, Chrome Web Mağazası, `chrome://` sayfaları ve gömülü çerçeveler (iframe) desteklenmez.
- Sayfadaki cümle değiştiyse Satır yer tahmin etmez; kelime defterde kalır, sayfada işaretlenmez.
- Eşitleme yoktur. Başka cihaza JSON yedeğiyle geçilir.
