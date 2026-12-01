# Üritused

Asukoht ettevõtja portaalis: **Üritused**, `/portaal/uritused?company=ETTEVOTTE_ID`.

## Õigused

Lisada, mustandit salvestada ja sisu muuta saab kinnitatud ettevõtte omanik, kelle ettevõttel on aktiivne Edendaja (2) või Eestvedaja (3) pakett. Alustaja paketis on lisamine lukustatud. Paketi lõppemine ei takista olemasoleva ürituse vaatamist, ülevaatuselt tagasivõtmist ega tühistamist. Erinevate ettevõtete andmed ja pildid on eraldatud.

## Vorm ja toimingud

- Ürituse nimi, kategooria, valikuline kaanepilt ning kirjeldus.
- Algus ja lõpp **Eesti aja järgi** (`Europe/Tallinn`), sõltumata kasutaja või serveri asukohast. Olematut suveajale ülemineku kellaaega ei aktsepteerita; sügisesel kella kordumisel kasutatakse esimest esinemist.
- Omavalitsus, toimumiskoha nimi ja täpsem aadress.
- Tasuta või tasuline sissepääs; valikuline pileti alghind eurodes.
- Eelregistreerimiseta osalemine, väline registreerimine või väline piletimüük. Lingid peavad olema HTTPS-aadressid.
- Korraldaja valikuline avalik e-post ja telefon.
- Nimekirja otsing ja olekufilter; mustandi salvestamine, eelvaade ja ülevaatusele saatmine.
- Ootel sisu muutmiseks tuleb see kõigepealt ülevaatuselt tagasi võtta.
- Tühistamine küsib põhjuse ja rakendub kohe. Andmed ning kinnitatud versioon säilivad; üritus saab tühistamise aja ja põhjuse. Tühistatud ürituse taasavamist selles versioonis ei ole.
- Salvestamisel kontrollitakse versiooni, et vanast vahelehest ei kirjutataks uuemaid andmeid üle.

`content` on muudetav versioon ja `published` on viimati kinnitatud versioon. Ettevõtja ei saa kinnitada ega avaldada üritust omal käel. 
## Admini ülevaatus ja avalik vaade

- Halduskeskuse menüü **Ürituste haldus** avab ülevaatuse järjekorra aadressil `/uritused`. Admin kinnitab esitatud versiooni või saadab selle märkusega parandusse. Kinnitamisel kontrollitakse uuesti ürituse andmeid ja ettevõtte paketti. Ettevõtja näeb märkust oma portaalis. Admin saab üritusi otsida ettevõtte või ürituse nime järgi ja filtreerida oleku järgi. Vaates **Avalikud** kuvatakse ka üritused, mille uued muudatused on ülevaatusel. Admin saab avaliku ürituse põhjendusega tühistada. Korraldaja näeb põhjust oma portaalis.
- Avalikus veebis kuvatakse aadressil `/uritused` kinnitatud ja veel kestvad või tulevased üritused. Otsida saab märksõna järgi ning filtreerida kategooria ja omavalitsuse järgi. Avaliku menüü link ilmub siis, kui kataloogis on vähemalt üks üritus.
- Avalikku detaililehte saab jagada aadressil `/uritused/:id`. Ettevõtja leiab selle lingi oma ürituste nimekirjast. Pärast tühistamist või lõppemist näitab sama link külastajale ürituse olekut. Osalemise lingid, kontaktiväljad ja tühistamise põhjus jäävad siis avalikust detailist välja.
- Avaliku vaate aluseks on kinnitatud versioon. Mustandi ja ülevaatusele esitatud muudatused jõuavad külastajani pärast kinnitamist.


## Paigaldamine

1. Rakenda `0007_company_events.sql` tavapärase `pnpm --filter @leek/db migrate` käsuga. Olemasolev `apps/api/dist/migrate-portal.js` migratsioonitee sisaldab samuti uut tabelit.
2. Uuenda API, webi ja admini rakendused. Kui migratsioon 0007 on juba rakendatud, piisab rakenduste uuendamisest.
3. Kaanepilt kasutab olemasolevat pildisalvestust. Ilma selle seadistuseta saab ülejäänud andmed salvestada; kaanepilt pole kohustuslik.

API: `GET` ja `POST /v1/my/companies/:id/events`. Muutmise tegevused: `draft`, `submit`, `withdraw`, `cancel`; igal tegevusel on ID ja oodatud versioon. API nõuab sessiooni, omanikuliikmelisust ning POST-päringul lubatud päritolu ja JSON-sisu.
