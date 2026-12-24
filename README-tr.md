# claudestair

**Her prompt için doğru Claude modelini ve eforunu senin yerine seçer.**

**Kota dostu:** kolay promptlar büyük model kotanı harcamaz.

*[English](README.md)*

claudestair, [Claude Code](https://code.claude.com/docs) için bir mod. Terminalde ve Claude Desktop'ın Code sekmesinde çalışır.

"Teşekkürler!" ile "sunucu neden iki günde bir çöküyor, bul" aynı modele ihtiyaç duymaz. Yine de çoğu kişi bir model seçip öyle bırakır. O zaman kolay işler pahalıya gelir ya da zor işler yeterince düşünülmez. claudestair her promptu önce okur. Sonra onu işi yapabilecek en alt basamağa gönderir.

```text
> http 409 ne demek
  haiku 5.5 · low · kısa bilgi sorusu

> kullanıcı listesine sayfalama ekle ve testlerini yaz
  sonnet 5.6 · medium · testli sıradan özellik

> login rastgele çöküyor, tekrar üretemiyorum, düzelt
  opus 5.6 · high · nedeni belirsiz hata, dikkatli analiz
```

*Yukarıdaki satırlar örnektir. Gerekçeyi sınıflandırıcı yazar, bu yüzden sende farklı çıkar.*

> Bu bir topluluk projesidir. Anthropic tarafından yapılmadı ve Anthropic ile bağlantısı yoktur.

## Kota dostu

Küçük işler küçük modellerde çalışınca Claude kullanım limitin daha uzun yeter. claudestair bunun üzerine kuruldu:

- **Alttan başlar.** Her prompt, yetmesi beklenen en küçük modele ve en düşük efora gider. Opus gerçekten gereken işlere kalır.
- **Kontrolü ucuzdur.** Ek çağrı low eforlu Haiku ile yapılır. Denememizde 80 çağrı API fiyatıyla 0,016 $ tuttu. Bu, prompt başına yaklaşık 0,0002 $ eder.
- **Tavanı vardır.** Sen izin vermeden Fable'ı kendiliğinden seçmez.
- **Ölçümü iyi çıktı.** Seçilen basamaklar, her şeyi high eforlu Opus'a göndermenin yaklaşık yarısına mal oldu. [İşe yarıyor mu?](#işe-yarıyor-mu) bölümüne bak.

Ne kadar tasarruf edeceğin promptlarına ve bugün kullandığın modele bağlıdır. Zaten her şeyi Haiku ile yapıyorsan claudestair daha az değil, daha çok kota kullanır.

## Kurulum

Claude Code 2.1.309 ya da üstü gerekir. Sürümünü `claude --version` gösterir.

```bash
claude plugin install claudestair --marketplace YZ-LLM/claudestair
```

Sonra **yeni** bir oturum aç. Claude Desktop'ta Code sekmesinde yerel bir oturum kullan. Modlar orada WSL ve SSH oturumlarında çalışmaz. Chat sekmesinde de çalışmaz.

Güncellemek ya da kaldırmak için:

```bash
claude plugin update claudestair@claudestair
claude plugin uninstall claudestair@claudestair
```

## Nasıl çalışır

1. Promptu gönderirsin.
2. Claude Haiku onu oturumun son dört mesajıyla birlikte okur. Denememizde bu yaklaşık bir saniye sürdü.
3. Haiku bir model ve bir efor seviyesi seçer. İki komşu basamak arasında kararsız kalırsa üsttekini alır.
4. Prompt orada çalışır. Tek bir satır seçimi ve kısa gerekçesini senin dilinde gösterir.

| Model | Hangi işler |
|---|---|
| Haiku | Sohbet, kısa sorular, çeviri, ad değiştirme, küçük düzeltmeler, iyi tarif edilmiş tek bir fonksiyon |
| Sonnet | Sıradan özellikler, nedeni belli hatalar, testler, kod açıklama, gündelik yazılar |
| Opus | Nedeni belirsiz hatalar, çok dosyalı değişiklikler, mimari, güvenlik, veri geçişi, eşzamanlılık |
| Fable | Yalnızca en zor işler. Varsayılan olarak kapalıdır, [Seçenekler](#seçenekler) bölümüne bak |

Efor seviyesi `low`, `medium`, `high`, `xhigh` ya da `max` olabilir.

## Modeli adıyla iste

Adını yazman yeter. Yazmadığın kısmı claudestair tamamlar.

| Yazdığın | Çalışan |
|---|---|
| `fable'a sor: ...` | En yeni Fable, eforu prompta göre seçilir |
| `fable 5.2'ye sor: ...` | Fable 5.2, eforu prompta göre seçilir |
| `fable max ile yap: ...` | En yeni Fable, `max` eforla |
| `fable 5.2 max ile yap: ...` | Tam olarak bu |

İstek yalnızca o prompt için geçerlidir. Belirlediğin en yüksek modeli aşabilir. `opus kullanma` yazmak Opus istemek sayılmaz. `bir haiku yaz` da şiir isteği olarak kalır.

## Komutlar

| Komut | Ne yapar |
|---|---|
| `/claudestair` | Durumu ve son seçimi gösterir |
| `/claudestair on` | Yönlendirmeyi açar |
| `/claudestair off` | Yönlendirmeyi kapatır |
| `/claudestair reset` | Tüm sohbetlerin ve bu sohbetin ayarlarını siler |

## Ayarları düz cümleyle değiştir

Promptuna şu cümlelerden biriyle başla. İngilizcesi de Türkçesi de çalışır.

| İngilizce | Türkçe | Etkisi |
|---|---|---|
| `turn off claudestair in this chat` | `bu sohbette claudestair'i kapat` | Bu sohbette yönlendirme yapılmaz |
| `always use opus in this chat` | `bu sohbette her zaman opus kullan` | Her prompt Opus'a gider, yalnızca efor seçilir |
| `use sonnet as the lowest model` | `en düşük model olarak sonnet seç` | Haiku hiç seçilmez |
| `set the highest model to fable` | `en yüksek model olarak fable seç` | En zor promptlarda Fable seçilebilir |

"Bu sohbette" demezsen ayar **tüm sohbetlerde** geçerli olur. `Ayar: bu sohbette her zaman opus` gibi bir satır ayarı doğrular. İçinde başka iş geçen bir cümle sıradan prompt sayılır. `testlerde her zaman sonnet kullan` buna örnektir.

## Seçenekler

Bunları eklentinin ayarlarından değiştir:

| Seçenek | Varsayılan | Anlamı |
|---|---|---|
| `classifier` | `haiku` | Promptu okuyup basamağı seçen model |
| `top_model` | `opus` | claudestair'in seçebileceği en yüksek model: `haiku`, `sonnet`, `opus` ya da `fable` |

## Gizlilik: ne çalıştırır, ne gönderir

- **Prompt başına bir ek model çağrısı.** İçinde promptun ve oturumun son dört mesajı bulunur. Uzun metinler kısaltılır. Modeli ve eforu birlikte yazarsan bu çağrı yapılmaz.
- **Nereye gider.** Claude Code üzerinden, kendi hesabınla Anthropic'e gider. Kullanımından düşer. Eklenti başka hiçbir servise bağlanmaz.
- **Ne saklar.** Ayarlarını ve yazdığın dilin adını, senin bilgisayarında.
- **İstekte neyi değiştirir.** Yalnızca ana sohbetin modelini ve efor seviyesini. Claude'un cevabına dokunmaz. Araç çağrısı eklemez, değiştirmez, silmez.
- **Ne ekler.** Bir modeli adıyla istediğinde, ayar değiştirdiğinde ya da hangi modelin cevapladığını sorduğunda Claude'a kısa bir not ekler.

## Bilmende yarar var

- **Artık model menüsü karar vermez.** Yönlendirme açıkken menü yalnızca slash komutları ve alt ajanlar için geçerlidir. Onlar yönlendirilmez.
- **Sınıflandırıcı hata verirse** ya da 8 saniyeyi aşarsa prompt oturumun kendi modeline gider.
- **Sürüm değişebilir.** Sürüm yazmazsan prompt, Claude Code'unun desteklediği en yeni sürüme gider. Satırda yazandan başka bir sürüm cevaplarsa ikinci bir satır çıkar: `Cevaplayan: ...`.
- **Model değiştirmenin bir bedeli var.** Her modelin prompt önbelleği ayrıdır. Uzun bir sohbette sık değişim tasarrufun bir kısmını götürebilir. `bu sohbette her zaman sonnet kullan` bunu önler.

## İşe yarıyor mu?

Kendi kendini denetleyen 10 kod göreviyle küçük bir deneme yaptık. Her görev ikişer kez çözüldü.

| Görevler nereye gitti | Çözülen | Maliyet |
|---|---|---|
| claudestair'in seçtiği basamağa | 20'de 20 | 0,48 $ |
| Hepsi Opus'a, high eforla | 20'de 20 | 1,01 $ |

Bu sonucu dikkatli oku:

- Sınıflandırıcı çağrılarının maliyeti dahil değil. 80 çağrı 0,016 $ tuttu.
- claudestair'in daha büyük bir basamak seçtiği 8 görevin hepsini low eforlu Haiku da çözdü. Yani claudestair orada fazla temkinliydi.
- Sonra tarifini değiştirdik. İyi tarif edilmiş tek fonksiyonlar artık Haiku'ya gitmeliydi. Bu yalnızca kısmen işe yaradı. Yeni bir Haiku basamağında iki denemeden biri başarısız oldu.
- Bütün görevler, tarifi net olan tek fonksiyonlardı. Deneme büyük projeler hakkında bir şey söylemez.

## Geliştirme

```bash
git clone https://github.com/YZ-LLM/claudestair
cd claudestair
claude plugin validate .
claude plugin test
```

| Dosya | İçerik |
|---|---|
| `hooks/register.js` | Claude Code'a bağlanır ve her isteği yönlendirir |
| `hooks/classify.js` | Sınıflandırıcının tarifi ve prompttaki model adlarının bulunması |
| `hooks/settings.js` | Düz cümleyle yazılan ayarlar |
| `hooks/texts.js` | İngilizce ve Türkçe sabit yazılar |
| `eval/` | Ölçümler, `node eval/run.mjs` ile çalışır |
| `tests/` | Testler |

Hangi işin hangi modele gittiğini değiştirmek için `hooks/classify.js` içindeki `MODEL_GUIDE` bölümünü düzenle.

## Lisans

[MIT](LICENSE)
