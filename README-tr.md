# claudestair

**Her prompt için doğru Claude modelini ve eforunu senin yerine seçer.**

**Kota dostu:** kolay promptlar büyük model kotanı harcamaz.

*[English](README.md)*

claudestair, [Claude Code](https://code.claude.com/docs) için bir mod. Terminalde ve Claude Desktop'ın Code sekmesinde çalışır.

"Teşekkürler!" ile "büyüme planımız için şu üç veritabanı tasarımını karşılaştır" aynı modele ihtiyaç duymaz. Yine de çoğu kişi bir model seçip öyle bırakır. O zaman kolay işler pahalıya gelir ya da zor işler yeterince düşünülmez. claudestair her promptu önce okur. Sonra onu işi yapabilecek en alt basamağa gönderir.

```text
> http 409 ne demek
  orta model · low · kısa bilgi sorusu

> bu projede giriş nasıl çalışıyor, anlat
  orta model · medium · var olan kodu açıklama

> veritabanını bölgelere ayırmanın risklerini tart
  güçlü model · high · dikkatli analiz gerekiyor

> kullanıcı listesine sayfalama ekle ve testlerini yaz
  Kod işi, menüde seçtiğin model yapıyor
```

*Yukarıdaki satırlar örnektir. Gerekçeyi sınıflandırıcı yazar, bu yüzden sende farklı çıkar. Gerçek satırda modelin adı ve sürümü yazar.*

> Bu bir topluluk projesidir. Anthropic tarafından yapılmadı ve Anthropic ile bağlantısı yoktur.

## Kod işleri sende kalır

Kod yazan, değiştiren, düzelten ya da inceleyen promptlar **yönlendirilmez**. Onları menüde seçtiğin model yapar, efor da senin seçtiğindir. claudestair geri kalan her şeyi yönlendirir: sohbet, sorular, açıklamalar, araştırma, yazı, çeviri, komutlar.

Kod işleri de yönlendirilsin istersen `/claudestair code on` yaz. Bunu yalnızca küçük görevlerde denedik, [İşe yarıyor mu?](#işe-yarıyor-mu) bölümüne bak. Adıyla istediğin ya da sabitlediğin model kod işlerini de yapar.

## Kota dostu

Küçük işler küçük modellerde çalışınca Claude kullanım limitin daha uzun yeter. claudestair bunun üzerine kuruldu:

- **Alttan başlar.** Her prompt, yetmesi beklenen en alt basamağa ve en düşük efora gider. En küçük model bunun dışındadır, [aşağıya](#nasıl-çalışır) bak. Büyük modeller gerçekten gereken işlere kalır.
- **Kontrolü ucuzdur.** Ek çağrı low eforla en ucuz modelde yapılır. Denememizde 80 çağrı API fiyatıyla 0,016 $ tuttu. Bu, prompt başına yaklaşık 0,0002 $ eder.
- **Ölçümü iyi çıktı.** Seçilen basamaklar, her şeyi high eforlu tek bir güçlü modele göndermenin yaklaşık yarısına mal oldu. [İşe yarıyor mu?](#işe-yarıyor-mu) bölümüne bak.

Ne kadar tasarruf edeceğin promptlarına ve bugün kullandığın modele bağlıdır. Zaten her şeyi küçük bir modelle yapıyorsan claudestair daha az değil, daha çok kota kullanır.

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
2. En ucuz model onu oturumun son dört mesajıyla birlikte okur. Denememizde bu yaklaşık bir saniye sürdü.
3. İşin ne kadar zor olduğuna karar verir ve bir efor seviyesi seçer. İki komşu basamak arasında kararsız kalırsa üsttekini alır.
4. Kod işi menüdeki modele gider. Diğer promptlar o zorluğa uyan modelde çalışır. Tek bir satır seçimi ve kısa gerekçesini senin dilinde gösterir.

| İşin zorluğu | Nereye gider |
|---|---|
| Sohbet, kısa sorular, çeviri, bilinen bir komutu çalıştırma | En küçüğün bir üstündeki model |
| Kod açıklama ya da özetleme, gündelik yazılar | Orta bir model, çoğu zaman aynısı |
| Dikkatli analiz, mimari ve güvenlik soruları | Güçlü bir model |
| Yalnızca en zor işler | Kullanabildiğin en güçlü model |

**En küçük model kendiliğinden hiç cevap vermez.** Yalnızca her promptun kısa kontrolünü yapar. Adıyla istersen, sabitlersen ya da `<model> gelebilir` yazarsan cevap verir.

Efor seviyesi `low`, `medium`, `high`, `xhigh` ya da `max` olabilir.

## Önemli olan kullanım limitin

Abonelikte önemli olan API fiyatı değil, kullanım limitidir. Anthropic her modelin limitten ne kadar yediğini yayımlamıyor. claudestair bunun yerine şunları kullanır:

- **Sıra fiyat listesinden gelir.** Aboneliklerde yapılmış iki bağımsız ölçüm model türleri için aynı sırayı buldu: [Eylül 2026](https://zenn.dev/tksfjt1024/articles/25c0ab111c277c?locale=en), [Kasım 2026](https://www.ironin.it/blog/claude-usage-limit-token-costs.html). Aradaki farklar fiyattakinden değişik çıktı. Ölçümler sürümlerin yalnızca bir kısmını kapsıyor.
- **Model değiştirmek bedava değildir.** Sohbeti görmemiş bir model önce hepsini okumak zorundadır. Bu, küçük modelin tasarrufundan daha çok limit yiyebilir. Uzun sohbette claudestair ikisini de tahmin eder. Sohbeti zaten bilen güçlü model daha az yiyecekse onda kalır, satır da bunu söyler. Tahmin kabadır.
- **En güçlü model iznini bekler.** Bazı planlarda limitten değil ücretli krediden düşer. Eklenti bunu göremez. claudestair abonelikte onu yalnızca daha önce menüden seçtiysen ya da `<model> gelebilir` yazarsan seçer. Modelleri öğrenirken ona da tek kelime sorar. Bu, o krediden çok küçük bir miktar yiyebilir.

## Yeni modeller için güncelleme gerekmez

Bu eklentinin içinde hiçbir model adı yazmaz. Adları kendisi öğrenir:

- Günde bir kez güncel Claude modellerinin ve fiyatlarının listesini okur.
- Bir şey değiştiyse her model türüne tek kelimelik bir soru sorar. Hesabının neleri kullanabildiği böyle anlaşılır.
- Modelleri fiyata göre sıralar. Dört zorluk seviyesini bu sıraya dağıtır.
- Her türün en yeni sürümünü kullanır. Eski bir sürüm yalnızca adıyla istersen çalışır.

Böylece yeni bir model kendi yerini bulur, kaldırılan model listeden düşer. Listeler okunamazsa claudestair son öğrendikleriyle devam eder.

## Modeli adıyla iste

Adını yazman yeter. Yazmadığın kısmı claudestair tamamlar.

| Yazdığın | Çalışan |
|---|---|
| `<model>'e sor: ...` | O modelin en yeni sürümü, eforu prompta göre seçilir |
| `<model> <sürüm>'e sor: ...` | O sürüm, eforu prompta göre seçilir |
| `<model> max ile yap: ...` | En yeni sürüm, `max` eforla |
| `<model> <sürüm> max ile yap: ...` | Tam olarak bu |

İstek yalnızca o prompt için geçerlidir. Belirlediğin en yüksek modeli aşabilir. `<model> kullanma` yazmak o modeli istemek sayılmaz. Adın yalnızca konu olarak geçmesi de istek sayılmaz.

## Komutlar

| Komut | Ne yapar |
|---|---|
| `/claudestair` | Durumu ve son seçimi gösterir |
| `/claudestair on` | Yönlendirmeyi tüm sohbetlerde açar |
| `/claudestair off` | Yönlendirmeyi tüm sohbetlerde kapatır |
| `/claudestair chat on` | Yönlendirmeyi yalnızca bu sohbette açar |
| `/claudestair chat off` | Yönlendirmeyi yalnızca bu sohbette kapatır |
| `/claudestair code on` | Kod işlerini de yönlendirir |
| `/claudestair code off` | Kod işlerini menüdeki modele bırakır (varsayılan) |
| `/claudestair reset` | Tüm sohbetlerin ve bu sohbetin ayarlarını siler |

## Ayarları düz cümleyle değiştir

Promptuna şu cümlelerden biriyle başla. İngilizcesi de Türkçesi de çalışır.

| İngilizce | Türkçe | Etkisi |
|---|---|---|
| `turn off claudestair in this chat` | `bu sohbette claudestair'i kapat` | Bu sohbette yönlendirme yapılmaz |
| `always use <model> in this chat` | `bu sohbette her zaman <model> kullan` | Her prompt o modele gider, yalnızca efor seçilir |
| `use <model> as the lowest model` | `en düşük model olarak <model> seç` | Daha küçük modeller hiç seçilmez |
| `set the highest model to <model>` | `en yüksek model olarak <model> seç` | Daha güçlü modeller hiç seçilmez |
| `only use <model> and <model>` | `sadece <model> ve <model> kullan` | Bugünkü diğer modeller seçilmez. Yeni çıkan bir model türü yine katılabilir |
| `never use <model>` | `<model> gelmesin` | O model hiç seçilmez |
| `never use <model>, unless a newer one comes out` | `<model> gelmesin ama daha yenisi çıkarsa gelsin` | Şimdiki sürümü seçilmez, daha yenisi seçilebilir |
| `<model> may answer again` | `<model> tekrar gelebilir` | O model için kural kalkar |
| `you may use all models again` | `tüm modelleri kullanabilirsin` | Bütün kurallar kalkar, en küçük model için de |

"Bu sohbette" demezsen ayar **tüm sohbetlerde** geçerli olur. `Ayar: bu sohbette her zaman <model>` gibi bir satır ayarı doğrular. İçinde başka iş geçen bir cümle sıradan prompt sayılır. `testlerde her zaman <model> kullan` buna örnektir.

Tam bu kelimeleri yazman gerekmez. Sınıflandırıcı başka söyleyişleri ve başka dilleri de anlar. Böyle bir kuralı ayrı bir mesaj olarak yaz, içinde kod işi olmasın. Yanlış anlayabilir, bu yüzden `Ayar:` satırına bak. Yasakladığın bir modeli adıyla istersen yine o cevaplar. Neyi yasaklarsan yasakla, her promptun kısa kontrolünü yine en ucuz model yapar.

## Gizlilik: ne çalıştırır, ne gönderir

- **Prompt başına bir ek model çağrısı.** İçinde promptun ve oturumun son dört mesajı bulunur. Uzun metinler kısaltılır. Modeli ve eforu birlikte yazarsan bu çağrı yapılmaz.
- **Nereye gider.** Claude Code üzerinden, kendi hesabınla Anthropic'e gider. Kullanımından düşer. Eklenti ayrıca Anthropic'ten iki liste okur: modeller ve fiyatları. Bu isteklerde sen ve işin hakkında hiçbir bilgi yoktur.
- **Ne saklar.** Ayarlarını, model listesini ve yazdığın dilin adını, senin bilgisayarında.
- **İstekte neyi değiştirir.** Yalnızca ana sohbetin modelini ve efor seviyesini. Claude'un cevabına dokunmaz. Araç çağrısı eklemez, değiştirmez, silmez.
- **Ne ekler.** Bir modeli adıyla istediğinde, ayar değiştirdiğinde ya da hangi modelin cevapladığını sorduğunda Claude'a kısa bir not ekler.

## Bilmende yarar var

- **Artık model menüsü karar vermez.** Yönlendirme açıkken menü yalnızca slash komutları ve alt ajanlar için geçerlidir. Onlar yönlendirilmez.
- **Sınıflandırıcı hata verirse** ya da çok yavaş kalırsa claudestair bir kez daha dener. Olmazsa prompt oturumun kendi modeline gider. Satır nedenini söyler.
- **Sürüm değişebilir.** Sürüm yazmazsan prompt, Claude Code'unun desteklediği en yeni sürüme gider. Satırda yazandan başka bir sürüm cevaplarsa ikinci bir satır çıkar: `Cevaplayan: ...`.
- **İlk prompt daha uzun sürer.** Kurulumdan hemen sonra claudestair modelleri öğrenir. Bu birkaç saniye alır.
- **Ultracode senin seçtiğin gibi kalır.** claudestair yalnızca ana sohbetin modelini ve eforunu seçer. İş akışındaki ajanlar menüdeki modeli kullanır.
- **Model değiştirmenin bir bedeli var.** Her modelin prompt önbelleği ayrıdır. claudestair bunu hesaba katar ama kabaca. `bu sohbette her zaman <model> kullan` bunu önler.

## İşe yarıyor mu?

Kod işlerini açıp kendi kendini denetleyen 10 görevle küçük bir deneme yaptık. Her görev ikişer kez çözüldü.

| Görevler nereye gitti | Çözülen | Maliyet |
|---|---|---|
| claudestair'in seçtiği basamağa | 20'de 20 | 0,48 $ |
| Hepsi tek bir güçlü modele, high eforla | 20'de 20 | 1,01 $ |

Bu sonucu dikkatli oku:

- Deneme, en küçük model dışarıda bırakılmadan önce yapıldı. Tasarruf şimdi büyük ihtimalle daha az, yeniden ölçmedik.
- Sınıflandırıcı çağrılarının maliyeti dahil değil. 80 çağrı 0,016 $ tuttu.
- claudestair'in daha büyük bir basamak seçtiği 8 görevin hepsini low eforlu en küçük model de çözdü. Yani claudestair orada fazla temkinliydi.
- Sonra tarifini değiştirdik. İyi tarif edilmiş tek fonksiyonlar artık en küçük modele gitmeliydi. Bu yalnızca kısmen işe yaradı. Böyle bir basamakta iki denemeden biri başarısız oldu.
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
| `hooks/catalog.js` | Hangi modellerin olduğunu öğrenir ve sıralar |
| `hooks/classify.js` | Sınıflandırıcının tarifi |
| `hooks/names.js` | Prompttaki model adlarını bulur |
| `hooks/settings.js` | Düz cümleyle yazılan ayarlar |
| `hooks/texts.js` | İngilizce ve Türkçe sabit yazılar |
| `eval/` | Ölçümler, `node eval/run.mjs` ile çalışır |
| `hooks/stair.js` | Kurallarına uyarak zorluğa uygun basamağı seçer |
| `tests/` | Testler |

Hangi işin nereye gittiğini değiştirmek için `hooks/classify.js` içindeki `LEVELS` bölümünü düzenle.

## Lisans

[MIT](LICENSE)
