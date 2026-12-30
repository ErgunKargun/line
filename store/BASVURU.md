# Chrome Web Mağazası başvurusu

Paneldeki alanlara sırayla kopyala. Panel: https://chrome.google.com/webstore/devconsole

## Göndermeden önce

- [ ] README'deki "Elle doğrulanacaklar" adımlarını kendi Chrome'unda dene.
- [ ] `store/images/4-ozet.png` içindeki özet, yerel örnek sayfa için elle yazılmış örnek bir yanıttır. Gerçek anahtarla aldığın bir özetin görüntüsüyle değiştir veya bu görseli yükleme.
- [ ] Gizlilik politikası bağlantısının açıldığını gizli pencerede kontrol et (`PRIVACY.md` master'da olmalı).

## Paket

[Son sürümdeki](https://github.com/ErgunKargun/line/releases/latest) `satir-chrome.zip`

## Mağaza girişi

**Dil:** Türkçe. İngilizce metni aynı sayfada ikinci dil olarak ekleyebilirsin.

**Kategori:** Eğitim (Education)

**Açıklama (Türkçe):**

> İnternette okurken bilmediğin kelimeye çift tıkla: Türkçesini ve İngilizce tanımını yerinde gör, kelime defterine eklensin.
>
> Haber, blog, bilim, tarih, yemek tarifi, teknik yazı… Satır her tür metinde çalışır.
>
> • İngilizce ↔ Türkçe sözlük pakette gelir, internetsiz çalışır
> • "Give up" gibi kalıpları tanır ve önerir
> • Birden çok anlamı olan kelimelerde diğer anlamları da gösterir
> • Yan panelde bu yazıdan kaydettiğin kelimeler ve bütün defterin
> • "Hatırlıyor musun?": kelimeler kendi cümlesinde sorulur, tekrar tarihi buna göre belirlenir
> • Yazının tamamının özeti: iki dilde, yazının dilinde veya seçtiğin dilde (isteğe bağlı, kendi yapay zekâ anahtarınla veya Satır üyeliğiyle)
> • Chrome'un yerel modeliyle bilgisayarında özet (isteğe bağlı; uygun bilgisayar ister, Türkçe yazıları desteklemez)
> • JSON yedeği ve CSV dışa aktarma
>
> Hesap gerekmez; defterin senin cihazında durur. İstersen Google ile giriş yapıp cihazların arasında eşitler veya özeti anahtarsız alırsın (ücretli üyelik). Satır sadece simgesine bastığın sekmede veya izin verdiğin sitelerde çalışır.
>
> Yapay zekâ özellikleri kapalı gelir. Açarsan sağlayıcını seçer, kendi anahtarını girer ve kullanım ücretini ona sen ödersin: OpenRouter, OpenAI, Anthropic, Gemini, Groq, xAI, DeepSeek veya Mistral.
>
> Sözlük verisi: Wiktionary katkıcıları (CC BY-SA 4.0) ve WordNet 3.1, © Princeton University.

**Description (English):**

> Double-click a word while reading online to see its Turkish meaning and English definition in place, and keep it in your notebook.
>
> News, blogs, science, history, recipes, technical articles: Satır works on any kind of text.
>
> • Includes an English ↔ Turkish dictionary that works offline
> • Recognises phrases such as "give up"
> • Shows the other meanings when a word has several
> • Side panel with the words from this article and your whole notebook
> • Reviews words in their original sentence and sets the next date from your answer
> • Summary of the whole article in two languages, in its own language or in one you choose (optional, with your own AI provider key or a Satır membership)
> • Summary on your own computer with Chrome's local model (optional; needs a suitable computer, no Turkish articles)
> • JSON backup and CSV export
>
> No account needed; your notebook stays on your device. You can sign in with Google to sync it between devices or to get summaries without a key (paid membership). Satır runs only in the tab where you click its icon, or on sites you allow.
>
> AI features are off by default. If you turn them on, you choose a provider, enter your own key and pay the provider for usage: OpenRouter, OpenAI, Anthropic, Gemini, Groq, xAI, DeepSeek or Mistral.
>
> Dictionary data: Wiktionary contributors (CC BY-SA 4.0) and WordNet 3.1, © Princeton University.

**Görseller:**

| Alan | Dosya |
|---|---|
| Mağaza simgesi 128×128 | `public/icon/128.png` |
| Ekran görüntüleri 1280×800 | `store/images/1-anlam.png` … `5-turkce.png` |
| Küçük tanıtım görseli 440×280 | `store/images/tanitim-440x280.png` |

**Destek adresi:** https://github.com/ErgunKargun/line/issues

## Gizlilik sekmesi

İnceleme ekibi için İngilizce yapıştır.

**Single purpose:**

> Satır helps people learn vocabulary from the web pages they read: it explains a selected word in place, saves it to a local notebook and helps the user review it.

**Permission justifications:**

| Alan | Metin |
|---|---|
| activeTab | Reads the page only after the user clicks the Satır icon, so a double-clicked word and its sentence can be explained and highlighted there. |
| scripting | Injects the bundled reading script into the tab the user activated, and registers it for sites the user explicitly allowed. |
| storage | Keeps the user's settings on the device and the optional API keys for the browser session. |
| sidePanel | Shows the word list, notebook, review and summary next to the page. |
| contextMenus | Adds a menu item for saving the selected text. |
| identity (optional) | Requested only when the user presses "Sign in with Google". Opens the sign-in window for the optional account, used for sync and membership. |
| Host permissions (optional) | No site access is granted at install. A site is requested only when the user chooses "Always on for this site". The address of one AI provider (openrouter.ai, api.openai.com, api.anthropic.com, generativelanguage.googleapis.com, api.groq.com, api.x.ai, api.deepseek.com or api.mistral.ai) is requested only when the user chooses that provider and turns it on. The Satır server is requested only when the user signs in; it syncs the notebook and, for members who choose it, summarizes the article they reviewed. |

**Remote code:** No, I am not using remote code. (Eklenti yalnızca veri yanıtı alır; dışarıdan kod çalıştırmaz.)

**Data usage.** Şunları işaretle:

- **Website content:** seçilen metin ve cümle saklanır; kullanıcı açarsa seçtiği yapay zekâ sağlayıcısına gider. Özet isteyen kullanıcının önizlediği yazı metni, seçimine göre kendi sağlayıcısına ya da Satır sunucusu üzerinden Cloudflare'deki modele gider; sunucu saklamaz
- **Web history:** kelimenin kaydedildiği sayfanın adresi ve başlığı cihazda saklanır; kullanıcı ayrıca seçerse eşitlenir
- **Personally identifiable information:** giriş yapan kullanıcının e-posta adresi
- **Authentication information:** kullanıcının kendi yapay zekâ sağlayıcısı anahtarları ve hesap oturumu

Ödeme eklentide değil, üyelik sayfasında Paddle ile yapılır; eklenti ödeme bilgisi toplamaz (**Financial and payment information** işaretlenmez).

Alttaki üç beyanı (veri satmama, amaç dışı kullanmama, kredi için kullanmama) işaretle; üçü de doğru.

**Privacy policy URL:** https://github.com/ErgunKargun/line/blob/master/PRIVACY.md

## Dağıtım

Eklenti ücretsizdir; isteğe bağlı üyelik ücretlidir ve açıklamada yazar. Görünürlük için önce **Liste dışı (Unlisted)** öneririm; bağlantıyı verdiğin herkes kurabilir.

## İnceleme notu (Test instructions)

> No account is needed. Open any English article, click the Satır toolbar icon, then double-click a word. A card with its Turkish meaning appears and the word is listed in the side panel. AI features are optional, off by default and need the tester's own key from one of the listed providers. Sign-in, sync and the paid membership are optional and off by default; they are not needed for the main features.

## Yeni sürüm yayınlamak

Her birleştirme GitHub'da yeni bir sürüm çıkarır; mağazaya göndermek ayrı ve elle yapılan bir adımdır.

1. GitHub'da Actions sayfasındaki son `master` çalışmasının bitmesini bekle. Son sürümün, göndermek istediğin commit'i gösterdiğini kontrol et ve `satir-chrome.zip` dosyasını indir.
2. Panelde aynı öğeye yükle. Kullanıcılara güncelleme kendiliğinden gider.

Görselleri yeniden üretmek için: `STORE=store/images npx playwright test store`

## Mağaza kaydı yayımlandığında

Mağazanın verdiği kimliği line-server içindeki `STORE_EXTENSION_ID` alanına yaz ve `EXTENSION_IDS` listesine ekle. Türkçe ve İngilizce üyelik sayfalarından kurulum bağlantısını ve eklentide Google girişini doğrula. Ekran görüntülerini yeni kitap logosu ve güncel temayla al.
