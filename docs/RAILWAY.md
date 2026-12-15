# Railway juurutamine

Lähtekood on ette valmistatud neljaks Railway teenuseks. Juurutamist pole selles paketis tehtud ega Railway keskkonda ühendatud.

1. Lisa repo GitHubi ja loo Railway projekt koos PostgreSQLiga.
2. Lisa samast repost neli teenust. Iga teenuse **Root Directory on repo juur**: workspace paketid peavad build'is nähtavad olema.
3. Vali igale teenusele Config File Path: `/apps/web/railway.json`, `/apps/portal/railway.json`, `/apps/admin/railway.json`, `/apps/api/railway.json`.
4. Railway build kasutab pnpm lockfile'i. Kui vaja, määra Node 22 või 24 ning luba Corepack. Ära kasuta Next.js `output: export` režiimi.
5. Määra domeenid ja allolevad muutujad. `$PORT` tuleb Railwaylt; seda ära kirjuta kindlaks.

## API
- `DATABASE_URL`: Railway PostgreSQLi ühendusviide.
- `DEMO_MODE=false`: päris andmebaasi lugemiseks.
- `ALLOWED_ORIGINS`: veebi, portaali ja admini täpsed HTTPS originid komaga eraldatult.

## Web
- `API_URL`: API teenuse privaatne või avalik URL (serverist kättesaadav).
- `SITE_URL`: avaliku veebi lõplik HTTPS URL.
- `PORTAL_URL`: iseteeninduse HTTPS URL.
- `DEMO_MODE=false`: päris API sisu, indekseerimine lubatud. Avaldamiseelses keskkonnas kasuta demo režiimi või keskkonna ligipääsupiirangut.

## Portal ja admin
- `SITE_URL`, `PORTAL_URL`, `ADMIN_URL`: vastavad avalikud URLid.
- `DEMO_MODE=false`: praegu annab sisule 404, sest autentimine on järgmine etapp.
- Ainult disaini tutvustamiseks võib eraldi testkeskkonnas panna `DEMO_MODE=true`. Näidisvaade ei kasuta päris kliendiandmeid ega salvesta.

## Andmebaas
Migratsioonid on `packages/db/migrations`. Rakenda kontrollitud migratsioon ühe korra enne API käivitamist:

```sh
pnpm --filter @leek/db migrate
```

Määratud peab olema `DATABASE_URL`. Ära pane migratsiooni kõigi nelja teenuse käivituskäsu sisse. Healthcheck `/health`: API kontrollib DB ühendust; Next teenused kontrollivad protsessi vastamist. Next teenuste healthcheck ei taga API kättesaadavust.

Pärast autentimise lisamist: tegelik sessioonide kontroll, usaldatud originid ja küpsiste domeenid, parooli taastamine ning päris rollikontrollid tuleb enne kliendiandmete kasutamist läbi testida.

### Parooli taastamine Brevo kaudu

1. Autendi Brevos saatjadomeen `loode24.ee` ja seadista saatja `no-reply@loode24.ee`. Lisa Brevo kuvatud DNS-kirjed Cloudflare’i.
2. Määra API teenuses `BREVO_API_KEY` ja kontrolli, et `BETTER_AUTH_URL=https://loode24.ee`.
3. Määra veebiteenuses `PASSWORD_RESET_EMAIL_ENABLED=true` ja kontrolli, et `SITE_URL=https://loode24.ee`.
4. Pärast mõlema teenuse avaldamist ava **Unustasid parooli?** ja testi taastamist eraldi kontoga.

Taastamislink aegub 15 minuti pärast ning seda saab kasutada ühe korra. Paroolivahetus lõpetab konto aktiivsed sessioonid. Veebitesti režiimi asemel kasutatakse e-posti, kui vastava teenuse e-posti seadistus on sisse lülitatud.

### Parooli taastamise ajutine veebitest

1. Registreeri eraldi tavakasutaja testkonto. Leia andmebaasist vastav `users.id`.
2. Määra API teenuses `PASSWORD_RESET_TEST_USER_ID` ja `PASSWORD_RESET_TEST_KEY`. Genereeri eraldi juhuslik võti käsuga `openssl rand -hex 32`.
3. Määra web-teenuses `PASSWORD_RESET_TEST_ENABLED=true`. Pärast teenuste taaskäivitust ava sisselogimislehel **Unustasid parooli?**, sisesta testkonto e-post ja testvõti ning määra uus parool.

Taastamisluba kehtib 15 minutit ja on ühekordne. Parooli muutmine lõpetab konto aktiivsed sessioonid. Testi lõpetamiseks eemalda API-st mõlemad testimuutujad ja eemalda web-teenusest `PASSWORD_RESET_TEST_ENABLED`.

### Päringute, kandideerimiste ja vastuste e-kirjad

Rakenda migratsioon `0012_inquiry_email_queue` koos tavapärase andmebaasimigratsiooniga. See lisab järjekorda pärast migratsiooni saabunud uued portaalipäringud, portaalis kandideerimised ning ettevõtte vastused. Vanad vestlused e-kirju ei käivita.

Saatmiseks kasutab API olemasolevaid `BREVO_API_KEY` ja `BETTER_AUTH_URL` väärtusi. Aadress `no-reply@loode24.ee` peab olema Brevos seadistatud. Järjekorda kontrollitakse iga 15 sekundi järel. Ajutisi saatmistõrkeid proovitakse uuesti ning püsiv tõrge jääb järjekorda olekuga `failed`.

Ettevõtte mitu lähestikku saadetud vastust annavad saajale ühe kirja viie minuti jooksul. Kirja link nõuab sisselogimist.
