# Satır Gizlilik Politikası

Yürürlük: 25 Aralık 2026

Satır, internette okurken kelime öğrenmeye yarayan bir Chrome eklentisidir. Geliştiricinin sunucusu yoktur. Geliştirici senden hiçbir veri almaz, toplamaz, satmaz.

## Cihazında saklananlar

- Kaydettiğin kelimeler, anlamları, notların ve tekrar tarihlerin
- Kelimenin geçtiği cümle ve çevresindeki kısa metin (ayarlardan kapatabilirsin)
- Kelimeyi kaydettiğin sayfanın adresi ve başlığı
- Ayarların, istek sayıların ve OpenRouter ile hazırlanan özetler
- OpenRouter API anahtarın; yalnızca tarayıcı oturumu boyunca

Bunlar eklentinin kendi alanında durur ve eşitlenmez. Kelimeleri tek tek silebilirsin; eklentiyi kaldırınca hepsi silinir.

## Hangi sayfalar okunur?

Satır yalnızca simgesine bastığın sekmede veya "Bu sitede hep açık" dediğin sitelerde çalışır. Parola ve form alanlarını okumaz. Bilinen posta, ödeme ve hesap sitelerinde çalışmaz; başka siteleri de ayarlardan kapatabilirsin.

## Dışarı ne gider?

Varsayılan ayarlarla hiçbir şey gitmez. İsteğe bağlı özellikler:

**OpenRouter.** Ayarlardan açıp kendi anahtarını girersen:

- Kelime sorarken seçtiğin ifade, dil kodları ve izin verdiysen geçtiği cümle `openrouter.ai` adresine gider.
- OpenRouter özeti istersen, göndermeden önce sana gösterilen yazı metni gider.
- Sayfanın adresi, başlığı ve notların gönderilmez.

İstekler, sen aksini seçmedikçe verileri toplamayan sağlayıcılarla sınırlanır. OpenRouter'ın kendi politikası geçerlidir: https://openrouter.ai/privacy

**Chrome çevirisi.** Dil paketini indirirsen indirmeyi Chrome yapar. Çeviri cihazında çalışır.

**Chrome yerel özeti.** Ayarlardan açarsan yazıyı Chrome'un kendi modeli cihazında özetler. Modeli Chrome indirir. Yazı metni dışarı gönderilmez, özet saklanmaz.

## Kullanım sınırı

Satır'ın Google API'lerinden aldığı bilgilerin kullanımı, Limited Use (Sınırlı Kullanım) gereklilikleri dahil [Chrome Web Mağazası Kullanıcı Verileri Politikası](https://developer.chrome.com/docs/webstore/program-policies/policies)'na uyar. Veriler reklam, kredi değerlendirmesi veya eklentinin amacı dışında bir iş için kullanılmaz.

## Sorular

https://github.com/ErgunKargun/line/issues

---

# Satır Privacy Policy

Effective: 25 December 2026

Satır is a Chrome extension for learning words while reading online. The developer runs no server and does not receive, collect or sell any of your data.

**Stored on your device:** saved words, meanings, notes and review dates; the sentence around a word (can be turned off); the address and title of the page where you saved it; settings, request counts and summaries made with OpenRouter; your OpenRouter API key, for the browser session only. Nothing is synced. You can delete words one by one, and removing the extension deletes everything.

**Pages it reads:** only the tab where you click the Satır icon, or sites you allow with "Always on for this site". It does not read password or form fields, and it does not run on known mail, payment and account sites.

**Sent elsewhere:** nothing by default. If you turn on OpenRouter and enter your own key, a word lookup sends the selected text, language codes and, if allowed, its sentence to `openrouter.ai`. An OpenRouter summary sends the article text shown to you beforehand. Page addresses, titles and notes are not sent. Unless you choose otherwise, requests are limited to providers that do not collect data. OpenRouter's own policy applies: https://openrouter.ai/privacy. If you download a Chrome language pack, Chrome downloads it and translation runs on your device. If you turn on local summaries, Chrome downloads its own model and summarizes on your device; the article is not sent anywhere and that summary is not stored.

**Limited use:** The use of information received from Google APIs will adhere to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/policies), including the Limited Use requirements. Data is not used for advertising, creditworthiness or any purpose unrelated to the extension.

**Questions:** https://github.com/ErgunKargun/line/issues
