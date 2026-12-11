# meilarem — Deniz Parlak portfolyo

Deniz temalı, pencereli kişisel portfolyo. Saf HTML/CSS/JS (framework yok, bağımlılık yok)
+ tek bir Vercel sunucusuz fonksiyonu (iletişim formu).

## Yerelde çalıştırma
```
npm run dev     # http://localhost:3000  (vercel.json'daki güvenlik başlıklarıyla)
npm test        # iletişim formu güvenlik testleri (14 test)
```
Formu yerelde gerçekten denemek için `.env.example` dosyasını `.env` olarak kopyalayıp
Resend anahtarını yaz. `.env` git'e girmez.

## Yayına alma (Vercel)
1. GitHub'da yeni bir repo aç, bu klasörü gönder.
2. vercel.com → Add New Project → repoyu seç (Framework: **Other**, build komutu yok).
3. Settings → Environment Variables: `RESEND_API_KEY`, `CONTACT_TO_EMAIL`, `CONTACT_FROM_EMAIL`.
4. Alan adı alınca: `sitemap.xml` içindeki `ALAN-ADIN` kısmını değiştir; Resend'de alan adını
   doğrulayıp `CONTACT_FROM_EMAIL`'i `iletisim@alanadin.com` gibi yap.

## Güvenlik özeti
- **CSP**: yalnızca kendi dosyalarımız; satır içi script/stil, dış kaynak, iframe'e gömme yok.
- HSTS, nosniff, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy, COOP/CORP.
- Dış istek yok: fontlar kendi sunucumuzda (KVKK/GDPR dostu), takip/çerez yok.
- Form uç noktası: yalnız POST+JSON, origin kontrolü, 10 KB sınırı, alan doğrulama ve
  uzunluk sınırları, kontrol karakteri temizliği (başlık enjeksiyonuna karşı), HTML kaçışı
  (XSS), bot tuzağı + süre kontrolü, IP başına hız sınırı, hatalarda ayrıntı sızdırmama.
- Gizli anahtar yalnızca ortam değişkeninde; `api/_lib` ve test dosyaları dışarıya sunulmaz.
- `/.well-known/security.txt` ile güvenlik bildirimi adresi.

## Doldurulacaklar
- Profil fotoğrafı: `.avatar` içindeki çizim yerine `assets/img/` altına webp konabilir.
