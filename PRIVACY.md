# Satır Gizlilik Politikası

Yürürlük: 28 Aralık 2026

Satır, internette okurken kelime öğrenmeye yarayan bir Chrome eklentisidir. Giriş yapmadan kullanırsan geliştiriciye hiçbir veri gitmez. İsteğe bağlı hesabı açarsan aşağıda yazan veriler geliştiricinin sunucusuna gider. Veriler satılmaz.

## Cihazında saklananlar

- Kaydettiğin kelimeler, anlamları, notların ve tekrar tarihlerin
- Kelimenin geçtiği cümle ve çevresindeki kısa metin (ayarlardan kapatabilirsin)
- Kelimeyi kaydettiğin sayfanın adresi ve başlığı
- Tema tercihin dahil ayarların, istek sayıların ve internetteki bir modelle hazırlanan özetler (kendi sağlayıcın veya Satır üyeliği)
- Girdiğin API anahtarları; yalnızca tarayıcı oturumu boyunca
- Giriş yaptıysan e-posta adresin, sunucunun hesabına verdiği rastgele numara, paketin, ödenmiş sürenin sonu, kalan özet hakkın ve oturum bilgin

Bunlar eklentinin kendi alanında durur; giriş yapmadıkça eşitlenmez. Kelimeleri tek tek silebilirsin; eklentiyi kaldırınca bu cihazdakiler silinir.

## Hangi sayfalar okunur?

Satır yalnızca simgesine bastığın sekmede veya "Bu sitede hep açık" dediğin sitelerde çalışır. Parola ve form alanlarını okumaz. Bilinen posta, ödeme ve hesap sitelerinde çalışmaz; başka siteleri de ayarlardan kapatabilirsin.

## Dışarı ne gider?

Varsayılan ayarlarla hiçbir şey gitmez. İsteğe bağlı özellikler:

**Yapay zekâ sağlayıcısı.** Ayarlardan OpenRouter, OpenAI, Anthropic, Google Gemini, Groq, xAI, DeepSeek veya Mistral'dan birini seçip açar ve kendi anahtarını girersen:

- Kelime sorarken seçtiğin ifade, dil kodları ve izin verdiysen geçtiği cümle yalnızca seçtiğin sağlayıcıya gider.
- Özet istersen, göndermeden önce sana gösterilen yazı metni gider.
- Sayfanın adresi, başlığı ve notların gönderilmez.
- Her anahtar yalnızca kendi sağlayıcısının adresine gider.

Gönderdiğin metni sağlayıcı kendi koşullarına göre işler; bazı ücretsiz planlar girdileri model eğitiminde kullanır. OpenRouter'da istekler, sen aksini seçmedikçe verileri toplamayan sağlayıcılarla sınırlanır. OpenAI'dan yanıtı saklamaması istenir.

**Hesap ve eşitleme.** Ayarlardan Google ile giriş yaparsan:

- Google'dan yalnızca hesap numaran ve e-posta adresin alınır; hesabını tanımak için sunucuda durur.
- Kelimelerin, anlamları, notların ve tekrar tarihlerin sunucuya gider ve diğer cihazlarına iner.
- Cümleler, sayfa adresleri, yazı başlıkları ve bağlam notları yalnızca "Cümleleri ve sayfa adreslerini de eşitle" seçeneğini açarsan gider. Seçim her cihazda ayrıdır ve kapalı gelir. Kapatınca bu cihazın gönderdikleri sunucudan çıkarılır; açık bıraktığın başka bir cihaz onları yeniden gönderebilir.
- API anahtarların ve ayarların gönderilmez.

Defterin sunucuda şifreli durur. Şifrenin anahtarı da sunucuda olduğu için geliştirici teknik olarak defteri açabilir; bu uçtan uca şifreleme değildir. Sunucu Cloudflare üzerinde çalışır. Çıkış yapmak sunucudaki kopyayı silmez. Ayarlardaki **Hesabı ve sunucudaki verileri sil** düğmesi süren üyeliğini durdurur, hesabını ve sunucudaki bütün kelimelerini siler; bu cihazdaki defterin kalır.

**Üyelikle özet.** "Eşitleme + Özet" üyesiysen ve özet ekranında "Satır üyeliği"ni seçersen:

- Göndermeden önce sana gösterilen yazı metni ve özetin dili, Satır'ın sunucusu üzerinden Cloudflare'deki bir yapay zekâ modeline gider. Sayfanın adresi, başlığı ve notların gönderilmez.
- Sunucu metni de özeti de saklamaz; yalnızca sınırları uygulamak için hesabının günlük özet sayısını tutar. Cloudflare bu metinleri model eğitmek için [kullanmadığını yazıyor](https://developers.cloudflare.com/workers-ai/platform/data-usage/).
- Bu seçim kapalı gelir. Kendi anahtarın çalışmazsa kendiliğinden bu yola geçilmez; tersi de olmaz.

**Üyelik ve ödeme.** "Üyelik al" veya "Üyelik sayfası" düğmesi Satır'ın sitesini bir dakika geçerli, tek kullanımlık bir kodla açar. Ödemeyi satıcı olarak Paddle alır; Paddle'a e-posta adresin ve hesabını tanıyan imzalı bir numara gider, kart bilgin Satır'a gelmez. Sunucuda yalnızca Paddle'ın müşteri ve abonelik numarası, paketin, durumu, ödenmiş sürenin sonu ve son ödeme denemesinin zamanı durur. Paddle, yasa gereği ödeme kayıtlarını saklar. O sayfada Açık veya Koyu temayı seçersen seçimin yalnızca tarayıcında saklanır. Ayrıntısı üyelik sayfasındaki gizlilik bölümündedir.

**Chrome çevirisi.** Dil paketini indirirsen indirmeyi Chrome yapar. Çeviri cihazında çalışır.

**Chrome yerel özeti.** Açarsan yazıyı Chrome'un kendi modeli cihazında özetler. Modeli Chrome indirir; Satır indirmeyi sana sormadan başlatmaz. Yazı metni dışarı gönderilmez, özet saklanmaz.

## Kullanım sınırı

Satır'ın Google API'lerinden aldığı bilgilerin kullanımı, Limited Use (Sınırlı Kullanım) gereklilikleri dahil [Chrome Web Mağazası Kullanıcı Verileri Politikası](https://developer.chrome.com/docs/webstore/program-policies/policies)'na uyar. Veriler reklam, kredi değerlendirmesi veya eklentinin amacı dışında bir iş için kullanılmaz.

## Sorular

https://github.com/ErgunKargun/line/issues

---

# Satır Privacy Policy

Effective: 28 December 2026

Satır is a Chrome extension for learning words while reading online. If you do not sign in, the developer receives none of your data. If you turn on the optional account, the data described below goes to the developer's server. Data is never sold.

**Stored on your device:** saved words, meanings, notes and review dates; the sentence around a word (can be turned off); the address and title of the page where you saved it; settings, request counts and summaries made with an online model (your own provider or the Satır membership); the API keys you enter, for the browser session only; if you sign in, your email address, a random account number given by the server, your plan, the end of the paid time, the summaries you have left and your session. Nothing is synced unless you sign in. You can delete words one by one, and removing the extension deletes everything on this device.

**Pages it reads:** only the tab where you click the Satır icon, or sites you allow with "Always on for this site". It does not read password or form fields, and it does not run on known mail, payment and account sites.

**Sent elsewhere:** nothing by default. If you choose an AI provider (OpenRouter, OpenAI, Anthropic, Google Gemini, Groq, xAI, DeepSeek or Mistral), turn it on and enter your own key, a word lookup sends the selected text, language codes and, if allowed, its sentence to that provider only. A summary sends the article text shown to you beforehand. Page addresses, titles and notes are not sent. Each key goes only to its own provider. The provider handles the text under its own terms, and some free plans use inputs to train models. With OpenRouter, requests are limited to providers that do not collect data unless you choose otherwise. OpenAI is asked not to store the answer. If you download a Chrome language pack, Chrome downloads it and translation runs on your device. If you turn on local summaries, Chrome downloads its own model and summarizes on your device; the article is not sent anywhere and that summary is not stored.

**Account and sync (optional):** if you sign in with Google, the server receives your Google account number and email address, used only to recognise your account. Your words, meanings, notes and review dates are sent to the server and to your other devices. Sentences, page addresses, article titles and context notes are sent only if you also turn on "Also sync sentences and page addresses", a separate choice on each device that is off by default. Turning it off removes what this device sent; another device where it is still on may send it again. Your API keys and settings are never sent. The notebook is stored encrypted, but the server holds the key, so the developer could technically open it; this is not end-to-end encryption. The server runs on Cloudflare. Signing out keeps the server copy; "Delete account and server data" in the settings stops a running membership and deletes the account and every word on the server.

**Summaries with a membership (optional):** if you have the "Sync + Summary" plan and choose "Satır membership" on the summary screen, the article text shown to you beforehand and the summary language go through Satır's server to an AI model at Cloudflare. The page address, title and your notes are not sent. The server keeps neither the text nor the summary; it only counts your summaries per day to apply the limits. Cloudflare [states](https://developers.cloudflare.com/workers-ai/platform/data-usage/) that it does not use such text to train models. This choice is off by default. If your own key fails, Satır never turns to this route by itself, nor the other way round.

**Membership and payment:** "Get membership" and "Membership page" open Satır's site with a code that works once and for one minute. Paddle sells the membership and takes the payment; it receives your email address and a signed number that identifies your account, and your card details never reach Satır. The server keeps only Paddle's customer and subscription numbers, your plan, its state, the end of the paid time and the time of your last payment attempt. Paddle keeps payment records as the law requires. The privacy section of the membership page has the details.

**Limited use:** The use of information received from Google APIs will adhere to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/policies), including the Limited Use requirements. Data is not used for advertising, creditworthiness or any purpose unrelated to the extension.

**Questions:** https://github.com/ErgunKargun/line/issues
