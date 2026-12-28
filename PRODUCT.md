# Product

<!-- impeccable:product-schema 1 -->

Yalnızca ürün gerçeği. Görünüş kararları `DESIGN.md`'de, kurallar `AGENTS.md`'de, ayrıntılı kullanım `README.md`'de durur.

## Platform

web

## Users

- İnternette başka bir dilde, çoğunlukla İngilizce okurken bir kelimeye takılan Türkler: haber, blog, bilim, yemek, tarih.
- Aynı ağırlıkta: teknik yazı okuyan yazılımcılar ve mühendisler. Terimlere sık takılır, yoğun ekrana alışkındır.

İkisi de o an kelime çalışmıyor, yazı okuyor. İş: anlamı bir bakışta alıp okumaya dönmek, kelimeyi kaybetmemek, sonra hatırlamak.

## Product Purpose

Kelimeye çift tıklanır; anlamı yerinde görünür, cümlesiyle birlikte deftere eklenir ve geçtiği yerlerde işaretlenir. Başarı: okuma bölünmez, kelime sonra kendi cümlesiyle hatırlanır.

## Positioning

Kelime, okunan satırdan koparılmaz: anlam o satırın yanında çıkar, kayıt o cümleyle tutulur, tekrar o cümleyle sorulur, işaret yazıya geri götürür. Sözlük pakettedir; hesap, sunucu ve ağ gerekmez.

## Operating Context

- Kart, yabancı bir web sayfasının üstünde kapalı bir shadow DOM içinde açılır; sayfanın rengi, yazı tipi ve sıkışıklığı bilinmez.
- Yan panel 320 px'e kadar daralır ve yazının yanında açık kalır.
- Ayarlar seyrek açılır; aranan tek bir seçenektir.

## Capabilities and Constraints

- Uzaktan yazı tipi, betik veya görsel yok; kullanılan her şey pakettedir ve lisansı uygundur.
- Çift tıktan ilk yanıta en çok 100 ms, yerel karta 150 ms (p95).
- Sayfadaki işaretler CSS Custom Highlight ile çizilir: renk, zemin ve alt çizgi olur; kutu, köşe veya ek metin olmaz.
- Arayüz Türkçe ve İngilizcedir. Karttaki alanları kullanıcı gizler veya sıralar.
- Özet ve eşitleme isteğe bağlıdır, kapalı gelir. Yerel kaynak, harici kaynak ve kaydedilmemiş önizleme arayüzde ayırt edilir.

## Brand Commitments

- Ad: Satır. Dil: sen diliyle, sade, abartısız Türkçe.

## Evidence on Hand

- Örnek yazılar `demo/`, mağaza metinleri `store/BASVURU.md`, ölçümler `PROGRESS.md`.
- Kullanıcı yorumu, indirme sayısı veya basın yok; uydurulmaz.

## Product Principles

1. Önce anlam: kartta ilk bakışta karşılık okunur, geri kalan istenince açılır.
2. Yazı başroldedir: arayüz sayfayla yarışmaz, okuma bitince çekilir.
3. Kelime cümlesiyle yaşar.
4. Dışarı ne gittiği, ne zaman gittiği görünür.

## Accessibility & Inclusion

- Metin karşıtlığı en az 4,5:1; açık ve koyu tema eşit değerdedir.
- Her işlem klavyeyle yapılır ve ekran okuyucuda adıyla okunur. Durum yalnızca renkle anlatılmaz.
- Hareket azaltma tercihine uyulur.
