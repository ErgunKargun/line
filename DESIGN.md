---
name: Satır
description: Karşılık, kelimenin hemen altında durur.
colors:
  accent: "#764329"
  accent-soft: "#F5EAD7"
  on-accent: "#FFFFFF"
  paper: "#FFFBF4"
  quiet: "#F7F0E5"
  ink: "#332117"
  muted: "#705A4C"
  rule: "#E6DAC8"
  warn: "#8A4A00"
  dark-accent: "#F1C08C"
  dark-accent-soft: "#39291F"
  dark-on-accent: "#301B10"
  dark-paper: "#201711"
  dark-quiet: "#2B1F18"
  dark-ink: "#FBF0DF"
  dark-muted: "#D2BCA8"
  dark-rule: "#4C3B31"
  dark-warn: "#F0B266"
typography:
  headline:
    fontFamily: "'Satir Text', system-ui, sans-serif"
    fontSize: "23px"
    fontWeight: 700
    lineHeight: 1.18
    letterSpacing: "-0.012em"
  question:
    fontFamily: "'Satir Text', system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 400
    lineHeight: 2
    letterSpacing: "-0.005em"
  meaning:
    fontFamily: "'Satir Text', system-ui, sans-serif"
    fontSize: "19px"
    fontWeight: 650
    lineHeight: 1.25
    letterSpacing: "-0.005em"
  word:
    fontFamily: "'Satir Text', system-ui, sans-serif"
    fontSize: "16.5px"
    fontWeight: 650
    lineHeight: 1.35
  body:
    fontFamily: "'Satir Text', system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "'Satir Text', system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: 1.45
rounded:
  tail: "4px"
  control: "8px"
  row: "10px"
  card: "14px"
  chip: "16px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.control}"
    padding: "4px 18px"
    height: "40px"
  button-secondary:
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "4px 12px"
    height: "36px"
  input:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "6px 10px"
    height: "38px"
  chip:
    textColor: "{colors.ink}"
    rounded: "{rounded.chip}"
    padding: "5px 12px"
    height: "32px"
  chip-hover:
    backgroundColor: "{colors.accent-soft}"
  word-row:
    textColor: "{colors.muted}"
    rounded: "{rounded.row}"
    padding: "7px 4px 8px 12px"
  word-row-hover:
    backgroundColor: "{colors.quiet}"
  card:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "14px 16px 4px"
    width: "348px"
---

# Design System: Satır

## Overview

**Creative North Star: "Satır arası"**

Karşılık, kelimenin hemen altında durur; satır arasına yazılmış çeviri gibi. Kart, liste satırı, tekrar cümlesi, özet ve logo aynı düzeni kullanır: üstte kelime veya cümle, altında kahverengi karşılık. Logo da kendi çevirisini taşır: Satır / line.

Zemin açık bej, yazı koyu, tek renk kahverengi. Arayüz okunan sayfayla yarışmaz. Açık ve koyu tema eşit değerdedir.

Kaynak dosyalar: renkler `src/ui/tokens.ts`, panel ve ayarlar `src/ui/page.css`, kart `src/ui/card.css.ts` ve `src/ui/card.ts`, kartın yeri `src/content/popover.ts`, sayfadaki işaretler `src/content/marks.ts`. Bu belge kodla çelişirse kodu doğrula, sonra ikisini birlikte düzelt.

**Key Characteristics:**
- Karşılık kelimenin altında ve kahverengi renginde.
- Alan etiketi az: kartta karşılığı etiketi değil rengi ve boyu ayırır. Etiket ekran okuyucuya kalır.
- Tek yazı ailesi, tek vurgu rengi, çizgiyle ayrılan düz yüzeyler.
- İkincil işler istenince açılır.

## Colors

Sıcak nötrler ve tek bir kahverengi. Kodda adlar `--accent`, `--accentSoft`, `--onAccent`, `--paper`, `--quiet`, `--ink`, `--muted`, `--rule`, `--warn`. Koyu tema aynı adlara `dark-` değerlerini verir.

### Primary
- **Kahverengi** (`accent`, #764329; koyuda #F1C08C): kelimenin alt çizgisi, karşılık, birincil düğme, seçili sekme ve seçenek, odak halkası, tekrar ilerlemesi.
- **Açık kahverengi** (`accent-soft`, #F5EAD7; koyuda #39291F): kartı açık kelimenin zemini, karta uzanan köprü, basılı iğne, anlam ve not düğmelerinin üzerine gelme zemini.

### Neutral
- **Kâğıt** (`paper`): ana zemin.
- **Sessiz** (`quiet`): üzerine gelinen veya açık satır, arama kutusu, ayarların sol menüsü.
- **Mürekkep** (`ink`): kelime, tanım, bağlantı. Geri alma çubuğunda ve "kaydedildi" bildiriminde zemin olur; yazı `paper` olur.
- **Soluk** (`muted`): cümlenin devamı, yardımcı metin, kaynak, tekrar aralığı, alan kenarlığı.
- **Çizgi** (`rule`): ayırıcı ve ikincil düğme kenarlığı.
- **Uyarı** (`warn`): hata ve dikkat metni. Yanında her zaman açıklama yazar.

### Named Rules
**Vurgu rengi.** Kahverengi yalnızca kelimenin alt çizgisi, karşılığı ve seçili ya da birincil durum içindir. Bağlantı, aralık ve alt etiket `ink` veya `muted` kalır; bağlantıyı alt çizgisi belli eder.

**The Karşıtlık Rule.** `ink`, `muted`, `accent` ve `warn`; `paper`, `quiet` ve `accentSoft` üstünde en az 4,5:1 verir. `onAccent` da `accent` üstünde aynı sınırı tutar. `tests/unit/core.test.ts` iki temayı da sınar; yeni bir metin ve zemin çifti kullanırsan teste ekle.

## Typography

**Font:** Atkinson Hyperlegible Next (kodda `Satir Text`), yedeği `system-ui, sans-serif`. Benzer harfleri kolay ayırır. Değişken yazı tipidir (200–800), OFL lisansıyla paketten gelir. Latin ve genişletilmiş Latin dışındaki yazılar sistem yazı tipine düşer.

Kapalı shadow root yazı tipi tanımlayamaz ve sayfanın güvenlik ilkesi yazı tipi adresini engelleyebilir. Bu yüzden içerik betiği yazı tipini bayt olarak ekler (`src/content/font.ts`). Panel ve ayarlar dosyayı paketten yükler.

### Hierarchy
- **Headline** (700, 23px, 1.18): boş durum ve tekrar başlığı. Ayarlarda 26px, özette 20px.
- **Question** (400, 22px, 2): tekrar cümlesi. Satır aralığı, karşılık iki satırın arasına sığsın diye geniştir.
- **Meaning** (650, 19px, 1.25): karttaki karşılık. Kelime de 19px, 700 kalınlıktadır.
- **Word** (650, 16.5px): listedeki kelime. Altındaki karşılık 15px, 550; yanındaki cümle 14px.
- **Body** (400, 15px, 1.45): genel metin. Kartta satır aralığı 1.42.
- **Label** (500, 13px): alt başlık ve yardımcı metin. En küçük metin 12.5px.

Sekme sayıları ve sonuç sayısı `tabular-nums` kullanır.

## Layout

- **Panel:** tek sütun, metin kenarı 18px. 320px genişlikte yatay taşma olmaz; `tests/e2e/shots.spec.ts` bunu 320 ve 440px'te ölçer. Dört sekme üstte sabit kalır.
- **Liste satırı:** solda kelime ve cümlenin devamı, altta karşılık, sağda 36px genişliğinde aç/kapat düğmesi. Cümle tek satırda kesilir, karşılık en çok iki satırdır.
- **Ayarlar:** 232px sol menü ve en çok 780px içerik. 760px altında menü üste geçer ve yatay kayar. 560px altında alanlar etiketin altına iner.
- **Kart:** en çok 348px genişlik; en çok 520px, ekranın %70'i veya kelimenin yanındaki boşluk kadar yükseklik. Fazlası kart içinde kayar; baş ve alt satır görünür kalır.

**The Kelime Sütunu Rule.** Liste satırında kelime hep başta durur; kelimeler alt alta taranır. Cümle kelimeden sonrasıyla sürer. Kelime cümleyi bitiriyorsa öncesindeki son dört sözcük ve kelimenin kendisi alıntılanır: **storm** …can trigger a retry storm.

## Elevation & Depth

Yüzeyler düzdür; bölümleri `rule` çizgisi, açık satırı `quiet` zemin ayırır. Gölge yalnızca içeriğin üstünde duran öğelerdedir: kart, satır önizlemesi, seçim düğmesi, geri alma çubuğu, "kaydedildi" bildirimi.

### Shadow Vocabulary
- **Yüzen, açık** (`box-shadow: 0 10px 30px -8px rgb(64 39 28/.28), 0 2px 6px rgb(64 39 28/.1)`)
- **Yüzen, koyu** (`box-shadow: 0 12px 30px -6px rgb(0 0 0/.7)`)

## Shapes

Düğme ve alan köşesi 8px; satır, arama kutusu ve bildirim 10px. Anlam seçeneği hap biçimindedir (16px). Kartın üç köşesi 14px, kelimeye bakan sol köşesi 4px'tir: kart altta ise sol üst, üstte ise sol alt.

Simgeler 16px, tek çizgi, 1.6 kalınlık (`src/ui/icons.ts`). Yalnız simgeli düğmenin erişilebilir adı vardır. Araç çubuğu simgesi de aynı fikri çizer: açık kitabın beyaz ve bal rengi sayfaları (`scripts/make-icons.mjs`).

## Components

### Sayfa kartı
- **Sıra:** kelime, sözcük türü ve alan; altında karşılık; sonra tanım ve cümleye özel not. Bu varsayılan sıradır; kullanıcı alanları gizleyebilir ve sıralayabilir.
- **Alt satır:** kayıt durumu ve kaynak solda; kaydet veya geri al, paneli aç, iğnele, diğer seçenekler sağda.
- **Çekmece:** başka anlamlar, diğer tanımlar, seçimi genişletme ve çeviri yönü tek çekmecededir. Anlam henüz kesin değilse başka anlamlar çekmecede değil, doğrudan kartta görünür.
- **Yer:** kelimenin 8px altında, 12px soldan başlar. Altta yer yetmezse ve üstte daha çok yer varsa üste çıkar. Taraf, kartın ilk yüksekliğine göre seçilir; çekmece açılınca kart taraf değiştirmez ve kelimeyi örtmez, içinde kayar. Tek istisna: seçilen yanda 180px'ten az yer varsa kart kelimenin üstüne gelebilir.
- **Köprü:** kelimenin `accentSoft` zemini 8px boşluğu geçip karta uzanır. Tonu temaya değil, sayfanın kendi zeminine göre seçilir. Kart kelimeyi örtüyorsa köprü çizilmez.
- **Hareket:** kart kelimenin tarafından 160ms'de açılır, `cubic-bezier(.2,.8,.2,1)`.

### Sayfadaki işaretler
CSS Custom Highlight ile çizilir; sayfanın DOM'u değişmez. Renk sayfanın zeminine göre açık veya koyu kahverengidir.

- **Bu yazıda kaydedilen:** 2px düz çizgi.
- **Defterde olan, burada kaydedilmemiş:** 2px noktalı çizgi.
- **Öğrenildikçe** (isteğe bağlı): 1px düz, sonra 1px noktalı ve soluk.
- **Kartı açık:** `accentSoft` zemin.
- **Panelden gidilen:** 1,8 saniye yarı saydam kahverengi zemin ve 3px çizgi.

### Liste satırı
Tıklayınca yazıdaki yerine gider; başka yazıdaysa ayrıntıyı açar. Üzerinde durunca karttaki bilgi önizlenir. Kesin olmayan anlamın yanında `muted` renkte ikinci anlam veya açıklama yazar. Ayrıntı, kartla aynı `renderCard` işlevini `embedded` olarak kullanır.

### Tekrar
Cümlede kelimenin yeri kahverengi çizgili boşluktur. Yanıt gelince kelime yerine, karşılık altına oturur (`ruby`, 220ms). 24 karakterden uzun karşılık cümleyi dağıtmasın diye aşağıda ipucu olarak yazılır. Not düğmelerinin altındaki aralık `muted` kalır.

### Düğmeler
- **Birincil:** kahverengi zemin, 600 kalınlık. Bir grupta tek birincil düğme olur.
- **İkincil:** `rule` kenarlık; üzerine gelince `muted` kenarlık ve `quiet` zemin.
- **Bağlantı:** `ink` yazı, `muted` alt çizgi; üzerine gelince çizgi 2px olur.
- **Boy:** panelde 36px, birincil 40px; kartta 36px, simgeli düğme 34 × 36px. Bağlantı düğmesi dahil hiçbir düğme 24px'ten kısa değildir.
- **Odak:** 2px kahverengi halka. Geri alma çubuğunda halka `paper`, seçim düğmesinde `ink` olur.
- **Kapalı:** %55 opaklık.

### Anlam seçenekleri
Hap düğme: karşılık ve yanında `muted` ipucu. 24 karakterden uzun ipucu (`SHORT_CUE`) sayfa kartında `title` ipucudur, panelde görünür metindir.

### Alanlar
`paper` zemin, `muted` kenarlık, 8px köşe. Arama kutusu kenarlıksız ve `quiet` zeminlidir. Hatalı alanın kenarlığı `warn` olur. Ayarlarda açma kapama 40 × 24px anahtardır; liste içindeki seçimler onay kutusudur.

### Sekmeler
Ad ve altında sayı. Seçili sekmede ad `ink` ve kalın, sayı ile alt çizgi kahverengidir. Ok tuşlarıyla gezilir.

### Açıklama balonu
Ayarlarda bir alanın veya başlığın kısa açıklaması adının yanındaki “i” simgesindedir (`src/options/Info.tsx`). Simge 16px çizim, 24px düğmedir ve adın son kelimesinden ayrılıp tek başına alt satıra düşmez.

- **Açılış:** üzerine gelince, odaklanınca veya dokununca; Escape, dışarı basma veya ayrılma kapatır. Sayfada hiçbir şey yerinden oynamaz.
- **Görünüm:** `paper` zemin, `rule` kenarlık, kart gölgesi, en çok 290px. Simgeye bakan köşe 4px, ötekiler 12px. Yer yetmezse sola veya üste geçer, pencere kenarına 12px'ten çok yaklaşmaz.
- **Açık kalanlar:** neyin gönderildiği, kimin saklayabileceği, neyin eşitlendiği, ücret, durum, uyarı ve lisans yazıları balona konmaz.

### Tema seçici
Sistem, Açık, Koyu: hap içinde üç simge (`src/ui/ThemePicker.tsx`). Panelde başlığın sağında, ayarlarda sol menünün en altında, 760px'ten dar pencerede logonun sağındadır.

## Do's and Don'ts

### Do:
- **Do** yeni bir yerde karşılık gösterirken onu kelimenin veya cümlenin altına, `accent` renginde koy.
- **Do** rengi `src/ui/tokens.ts` içinden al ve iki temada da değer ver.
- **Do** yeni ikincil kart işini çekmeceye koy; ilk bakışta karşılık okunsun.
- **Do** panelde her yeni ekranı 320px'te, açık ve koyu temada dene.
- **Do** her hareketi `prefers-reduced-motion` altında kapat; `*` seçicisi `::before` ve `::after`'ı kapsamaz, ikisi ayrıca yazılıdır.

### Don't:
- **Don't** kahverengiyi bağlantı, aralık veya alt etiket için kullanma.
- **Don't** liste satırında kelimenin önüne metin koyma.
- **Don't** panelde bir bilgiyi yalnızca `title` ipucuna bırakma.
- **Don't** uzaktan yazı tipi, görsel veya simge yükleme.
- **Don't** durumu yalnızca renkle anlatma; yanında metin veya simge olsun.
