# Satır

İnternette okurken kelimeye çift tıkla; anlamını yerinde gör, defterine eklensin, kaybolmasın. Haber, blog, bilim, tarih, yemek, yazılım: her tür metinde çalışır.

Satır bağımsız bir Chrome eklentisidir (Manifest V3, Chrome 138+). Hesap gerekmez. Defter bu cihazda, eklentinin kendi IndexedDB alanında durur; istersen Google ile giriş yapıp diğer cihazlarınla eşitleyebilir ve özeti Satır'a yazdırabilirsin (ücretli üyelik).

Yan panelin üstünden veya ayarların menüsünden Sistem, Açık veya Koyu temayı seçebilirsin. Ayarlardaki “i” simgesinin üzerine gelince, ona dokununca veya klavyeyle ulaşınca açıklaması sayfanın üstünde açılır. Neyin gönderildiği, ücretler ve uyarılar simgenin arkasına konmaz; hep açıkta durur.

## Kurulum

### Hazır paketle

1. [Son sürümden](https://github.com/ErgunKargun/line/releases/latest) `satir-chrome.zip` dosyasını indir ve kalıcı bir klasöre aç.
2. Chrome'da `chrome://extensions` adresine git, sağ üstten **Geliştirici modu**'nu aç.
3. **Paketlenmemiş öğe yükle**'ye bas ve açtığın klasörü seç.
4. Araç çubuğundaki yapboz simgesinden Satır'ı sabitle.

Klasörü silersen veya taşırsan eklenti çalışmaz. **Eklentiyi kaldırmak defteri de siler**; önce Ayarlar → *Yedek ve dışa aktarma* → *JSON yedeği indir*.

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
3. İlk paragraftaki **jitter** kelimesine çift tıkla. Karşılık, tanım ve cümledeki anlamı gösteren kart çıkar; kelime panele eklenir. Başka anlamlar, seçimi genişletme ve çeviri yönü kartın sağ altındaki açılır düğmededir.
4. **Escape** ile kapat, fareyi kelimenin üzerinde beklet: aynı kart ağa çıkmadan yeniden gelir.
5. Üstteki *Network jitter* bağlantısına git, simgeye yeniden bas ve oradaki *jitter*'a çift tıkla: bu kez ağdaki anlamı görünür.
6. İki ila sekiz kelime seçersen **İfadeyi ekle** düğmesi çıkar. Örnek: *at least once*.
7. Gündelik bir metin için `http://127.0.0.1:4173/general.html` sayfasını dene: *harvest*, *reluctant*, *gave up*.

Kendi okuduğun yazılarda da aynı simgeye basman yeterli. Hep açık kalmasını istediğin sitede paneldeki **Bu sitede hep açık**'ı kullan; Chrome ayrıca izin sorar.

| Kısayol | İş |
|---|---|
| `Alt+Shift+S` | Bu sekmede başlat, paneli aç |
| `Alt+Shift+K` | Seçimi ekle |
| `Alt+Shift+N` | Sayfadaki sıradaki işaretli kelimeye git |
| `Escape` | Kartı kapat |

Kısayollar `chrome://extensions/shortcuts` sayfasından değişir. Seçime sağ tıklayıp menüden de ekleyebilirsin.

## Neyi, nereden buluyor?

Önce defterine, sonra paketteki sözlüklere bakar. Bir yapay zekâ sağlayıcısını veya Chrome çevirisini açtıysan sonra onları kullanır.

| Kaynak | Kapsam | Ağ |
|---|---|---|
| **Sözlük** | Yaklaşık 46 bin İngilizce kelime ve kalıp, 48 bin Türkçe madde. Gündelik ve genel dil. | Yok |
| **Teknik sözlük** | Yazılım terimleri için küçük bir ek. Yalnızca cümle teknikse veya terimi daha önce kaydettiysen öne geçer. | Yok |
| **WordNet 3.1** | 147.145 İngilizce kelimenin İngilizce tanımı | Yok |
| **Chrome çevirisi** | Sözlükte olmayanlar için cihaz üzerinde çeviri. Dil paketi Ayarlar'dan bir kez indirilir; panel veya ayarlar sayfası açıkken çalışır. | Yalnızca paket indirme |
| **Chrome yerel özeti** | İsteğe bağlı. Yazının özeti, yazının dilinde. | Yok (model sana sorulduktan sonra iner) |
| **Yapay zekâ sağlayıcısı** | İsteğe bağlı. Cümleye göre çeviri, tanım ve özet. Kendi anahtarın ve ücretin. | Var |
| **Satır üyeliği** | İsteğe bağlı. Yalnızca özet; anahtar istemez. | Var |

Paketteki sözlük, kelimenin çevresindeki sözcüklere bakarak anlamları sıralar ama doğru anlamı garanti etmez. Birden çok anlam varsa kart bunu söyler ve diğerlerini seçmene izin verir.

Arayüz *Atkinson Hyperlegible Next* yazı tipiyle gelir; dosyaları paketin içindedir, internetten alınmaz.

**Lisanslar.** Sözlük verisi Wiktionary ve Vikisözlük'ten türetilmiş `@langle/en-tr` paketinden gelir; bazı anlamları ve sıralamayı yapay zekâ üretmiştir. Veri ve türetilen dosyalar CC BY-SA 4.0 lisanslıdır (`dictionary/LICENSE.txt`). WordNet, Princeton University'nin lisansıyla dağıtılır (`wordnet/LICENSE.txt`). Yazı tipi SIL Open Font License 1.1 lisanslıdır (`font/LICENSE.txt`).

### Yapay zekâyı açmak

Ayarlar → *Yapay zekâ* → sağlayıcını seç, aç ve anahtarını gir. OpenRouter, OpenAI, Anthropic (Claude), Google Gemini, Groq, xAI (Grok), DeepSeek ve Mistral çalışır. Aynı anda biri etkindir; her birinin modelleri ayrı hatırlanır.

- Kelime ve özet modelini ayrı seçebilirsin. OpenRouter dışındakiler ucuz bir modelle hazır gelir.
- Aylık bütçe model fiyatıyla hesaplanır. OpenRouter fiyatı listesinde verir. Ötekilerde önerilen modelin fiyatı 28 Aralık 2026 tarihlidir; başka model seçersen fiyatı sen yazarsın, yazana kadar istek gitmez.
- Modelden yanıt vermeden önce ücretli "düşünme" yapmaması istenir. Buna izin vermeyen modelde en düşük düzey kullanılır.
- Anahtarlar yalnızca oturum boyunca `chrome.storage.session` içinde durur; Chrome'u kapatınca yeniden girersin. Her anahtar yalnızca kendi sağlayıcısına gider.
- Kesin harcama sınırı için sağlayıcının sitesinde anahtara limit koy.

## Tekrar

**Tekrar** sekmesi yazı sonunda en fazla beş kelime sorar: önce zor işaretlediklerin, sonra o yazıda en çok seçtiklerin. Kelime kendi cümlesinde boş bırakılır; istersen önce İngilizce tanım, sonra Türkçe karşılık ipucu olarak açılır.

| Yanıt | Sonraki tekrar |
|---|---|
| Bildim | Bir üst basamak: 1, 3, 7, 16, 35, 90 gün |
| Zorlandım | Basamak değişmez, süre yarıya iner (en az 1 gün) |
| Bilemedim | 10 dakika sonra, baştan |

Karta bakmak yanıt sayılmaz. Sekmenin altında zamanı gelen kelime sayısı görünür; ekran yarın ve önümüzdeki yedi günde kaç kelimenin geleceğini de söyler.

## Özet

**Özet** sekmesi yazının tamamını baştan sona özetler: bir ana fikir ve 3–5 önemli nokta. Kaydettiğin kelimelerle veya onların geçtiği paragrafla sınırlı değildir. İstersen yalnızca seçtiğin bölümü de özetletebilirsin.

- **Dil:** özet iki dilde (öğrendiğin dil ve altında ana dilin), yazının kendi dilinde veya seçtiğin tek bir dilde yazılır. Seçim hatırlanır.
- **Akış:** özet yazılırken görünür. Bağlantı yarıda koparsa gelen bölüm kalır ve eksik olduğu yazılır.
- **Tek istek:** yazı tek istekte gider; en fazla 120.000 karakter (yaklaşık 20.000 kelime). Daha uzunsa bir bölüm seçmen istenir. Aynı yazı, dil ve hazırlayan için ikinci kez istek gitmez.
- **Hazırlayan:** *Kendi anahtarım* (Ayarlar → *Yapay zekâ*; ücretini sağlayıcına ödersin) veya *Satır üyeliği* (aşağıda). Biri çalışmazsa ötekine kendiliğinden geçilmez.

Bu özet yalnızca düğmeye basınca çalışır. Önce gönderilecek metni ve modelle tahmini tüketimi ya da kalan özet hakkını gösterir. Her madde kaynak paragrafa bağlıdır; yazıda olmayan bir paragrafa atıf yapan madde gösterilmez. Sayılar kaynakla veya iki dil arasında uyuşmazsa ya da olumsuzluk iki dilde farklıysa madde işaretlenir. Bu denetim basit bir ön kontroldür, özetin doğru olduğunu kanıtlamaz.

**Bu bilgisayarda özet.** Ayarlardan veya bilgisayarın uygunsa *Özet* sekmesinden açarsan Chrome'un kendi modeli yazıyı bilgisayarında özetler. Anahtar ve ücret istemez, metin dışarı çıkmaz, özet kaydedilmez. Kapalı gelir. Özet yazının dilinde olur; hangi dillerin çalıştığını Chrome belirler, Türkçe yoktur. Maddeler kaynak paragrafa bağlanmaz ve doğruluk denetiminden geçmez; Chrome bu bilgiyi vermiyor. Güçlü bir bilgisayar ister. Ayarlar bilgisayarın uygun olup olmadığını Chrome'a sorar ve gösterir; uygun değilse seçenek açılamaz. Yapay zekâ sağlayıcısına kendiliğinden geçilmez.

Model bilgisayarında yoksa Satır indirmeden önce sorar: birkaç GB yer kaplar ve 22 GB boş disk ister. *Vazgeç* dersen hiçbir şey inmez. İndirme başladıktan sonra vazgeçersen Chrome indirmeyi sürdürebilir. Eklentiler modeli silemez; alanı geri almak için Chrome ayarlarında *Cihaz üzerinde yapay zeka* seçeneğini kapat. Satır bu ayarı açan düğmeyi, indirmeden vazgeçtiğinde ve özellik kapalıyken model bilgisayarındaysa gösterir. O seçeneği kapatmak, aynı modeli kullanan Chrome özelliklerini de durdurur.

## Hesap ve eşitleme

Ayarlar → *Hesap ve eşitleme* → **Google ile giriş yap**. Kelimeler, anlamlar, notlar ve tekrar tarihleri diğer cihazlarınla eşitlenir. Cümleler ve sayfa adresleri kapalı gelen ayrı bir seçenektir; kapalıyken diğer cihaz kelimeyi cümlesiyle değil tanımıyla sorar.

- Değişiklikler birkaç saniye içinde gider. Diğer cihazlardan gelenler yazı açıkken yaklaşık beş dakikada bir alınır.
- Aynı kelime iki cihazda birden değişirse iki hali birleştirilir; not ve anlam seçimi gibi yalnızca bir yanda değişenler korunur. Bir cihazda düzenlenip ötekinde silinen kelime kalır.
- Göndermek üyelik ister; almak istemez.
- Defter sunucuda şifrelidir ama anahtar da oradadır; uçtan uca şifreleme değildir.

### Üyelik

İki paket vardır; **Eşitleme + Özet** ötekini de kapsar. Fiyatlar üyelik sayfasındadır.

| | Eşitleme | Eşitleme + Özet |
|---|---|---|
| Cihazlar arası eşitleme | 50 MB | 50 MB |
| Satır'ın hazırladığı özet | Yok | Ayda 200, günde 20; yazı başına 120.000 karakter |

- **Üyelik al** düğmesi (Ayarlar → *Hesap* ve özet ekranı) üyelik sayfasını hesabınla açar. Oturum bilgin adrese yazılmaz; sayfa bir dakika geçerli, tek kullanımlık bir kod alır.
- Bütün üyelerin ortak günlük sınırı 200 özettir; dolarsa hakkından düşmez.
- Önbellekteki özet hak harcamaz. Yarıda kesilen özet harcar, çünkü model çalışmıştır.
- Kendi anahtarınla özet üyelik istemez.

Sunucu, girişi yalnızca tanıdığı eklenti kimliklerinden kabul eder. GitHub'dan indirilen paketin kimliği açıldığı klasöre göre değiştiği için giriş orada şimdilik yalnızca geliştiricinin kurulumunda çalışır; mağaza sürümünde herkes için açılacak.

Sunucu ayrı ve kapalı bir depodadır (`line-server`). Adresi `src/core/server.ts` içindedir.

## İzinler

| İzin | Neden | Ne zaman |
|---|---|---|
| `activeTab` | Simgeye bastığın sekmeyi okumak | Yalnızca sen basınca; o sayfadan ayrılınca biter |
| `scripting` | Okuma betiğini o sekmeye koymak | Sekme veya site izni varken |
| `storage` | Ayarlar; oturumluk anahtar; giriş yaptıysan hesap oturumu | Her zaman |
| `identity` (isteğe bağlı) | Google ile giriş penceresi | Giriş düğmesine basınca |
| `sidePanel` | Yan panel | Her zaman |
| `contextMenus` | Sağ tık menüsünde seçimi eklemek | Her zaman |
| Site erişimi (isteğe bağlı) | "Bu sitede hep açık" | Yalnızca onayladığın site |
| Seçtiğin sağlayıcının adresi (isteğe bağlı) | Çeviri ve özet | Yalnızca o sağlayıcıyı açınca |
| Satır sunucusu (isteğe bağlı) | Hesap, eşitleme ve üyelikle özet | Giriş düğmesine basınca |

Parola ve form alanları, düzenleyiciler, kod blokları, gizli öğeler ile posta, ödeme ve hesap siteleri okunmaz. "Hiç çalışmasın" listesi her izinden önce gelir.

## Veri akışı

| Veri | Durduğu yer | Dışarı çıkar mı? |
|---|---|---|
| Kelime, anlam, not, tekrar tarihi | Bu cihaz; giriş yaptıysan eşitleme sunucusu | Yalnızca giriş yaparsan veya dışa aktarırsan |
| Kaynak cümle ve çevresi | Bu cihaz; ayardan kapatılabilir | Yapay zekâ ve cümle gönderimi açıksa seçimin geçtiği kısaltılmış tek cümle. Eşitlemede yalnızca ayrıca seçersen |
| Sayfa adresi ve başlığı | Bu cihaz | Yalnızca eşitlemede ayrıca seçersen |
| Makale metni | Kalıcı tutulmaz | Yalnızca internetteki modelle özet için, önizleyip onayladığında: seçimine göre kendi sağlayıcına ya da Satır sunucusu üzerinden Cloudflare Workers AI'a |
| API anahtarları | Oturum belleği | Her biri yalnızca kendi sağlayıcısına; yedeğe ve CSV'ye girmez |
| Özetler | İnternetteki modelin özeti bu cihazda önbellekte; yerel özet saklanmaz | Hayır |

OpenRouter istekleri varsayılan olarak veri toplamayan sağlayıcılarla sınırlanır. Öteki sağlayıcılarda kendi koşulları geçerlidir. Yerel moddan kendiliğinden harici servise geçilmez.

## Testler

```bash
npm run check
```

Bu komut kod kurallarını, tip denetimini, birim testlerini, derlemeyi ve tarayıcı testlerini çalıştırır. Tarayıcı testleri için bir kez `npx playwright install chromium` gerekir. Sağlayıcı yanıtları yerel bir sahte sunucudan gelir; ücretli çağrı yapılmaz. Son sonuçlar: [PROGRESS.md](PROGRESS.md). Çalışma kuralları: [AGENTS.md](AGENTS.md). Bağımsız inceleme: [docs/REVIEW_PROMPT.md](docs/REVIEW_PROMPT.md). Mağaza başvurusu: [store/BASVURU.md](store/BASVURU.md). Gizlilik: [PRIVACY.md](PRIVACY.md).

## Elle doğrulanacaklar

Otomasyon Chrome'un kendi izin pencerelerine basamaz. Kurulumdan sonra bir kez dene:

1. Bir blog yazısında simgeye bas, panelde **Bu sitede hep açık**'ı seç, Chrome'un penceresinde izin ver. Sayfayı yenile: Satır kendiliğinden açılmalı.
2. Ayarlar → *Gizlilik ve siteler* → *Hep açık olduğu siteler* → **Kaldır**. Açık sayfadaki işaretler kaybolmalı; yenileyince Satır başlamamalı.
3. Bir ifade seçip `Alt+Shift+K`'ye bas, sonra başka bir ifadede sağ tık menüsünü dene.
4. Ayarlar → *Diller* → *Çeviri yönleri* → **İndir**. Paket inince sözlükte olmayan bir kelimenin Türkçe karşılığı panel açıkken gelmeli.
5. Yapay zekâ kullanacaksan seçtiğin sağlayıcının anahtarıyla bir kelime ve kısa bir özet dene.
6. Yerel özeti kullanacaksan İngilizce bir yazıda *Bu bilgisayarda özetle*'ye bas. Model yoksa önce onay sorulmalı. Sonra Ayarlar → *Bu bilgisayarda özet*'i kapat ve **Chrome ayarlarını aç**'a bas: *Cihaz üzerinde yapay zeka* seçeneği o sayfada veya *Sistem* bölümünde olmalı.

## Bilinen sınırlar

- Yalnızca İngilizce ↔ Türkçe yerel olarak hazırdır. Diğer diller Chrome dil paketi veya yapay zekâ sağlayıcısı ister.
- PDF görüntüleyici, Chrome Web Mağazası, `chrome://` sayfaları ve gömülü çerçeveler (iframe) desteklenmez.
- Sayfadaki cümle değiştiyse Satır yer tahmin etmez; kelime defterde kalır, sayfada işaretlenmez.

## Lisans

© 2026 Ergun Kargun. Kod [GNU AGPL 3.0](LICENSE) lisanslıdır (`AGPL-3.0-only`): kullanabilir, değiştirebilir ve dağıtabilirsin; değiştirdiğin sürümü dağıtır veya ağ üzerinden sunarsan kaynak kodunu da aynı lisansla açman gerekir. Garanti verilmez.

Sözlük verisi ve yazı tipi bu lisansın dışındadır: `dictionary/` CC BY-SA 4.0, `wordnet/` Princeton WordNet, `src/ui/font/` SIL OFL 1.1 lisansıyla gelir.
