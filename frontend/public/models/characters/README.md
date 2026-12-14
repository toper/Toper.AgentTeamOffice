# Postacie biura

Awatary i animacje pochodzą z biblioteki **Microsoft Rocketbox** (<https://github.com/microsoft/Microsoft-Rocketbox>), licencja MIT, Copyright (c) 2020 Microsoft. Pełny tekst licencji jest w [LICENSE-ROCKETBOX.md](LICENSE-ROCKETBOX.md) i musi zostać przy tych plikach.

Pliki GLB (geometria z kompresją meshopt, tekstury WebP, poziom „mid”) i paczki animacji `anims-*.glb` to niezmienione pliki z wydania v0.1.3 projektu [ch-bas/rocketbox-threejs](https://github.com/ch-bas/rocketbox-threejs) (MIT). Zmieniono tylko nazwy plików:

| Plik | Źródło |
| --- | --- |
| business-female-01.glb | Business_Female_01.mid.glb |
| business-female-02.glb | Business_Female_02.mid.glb |
| business-female-03.glb | Business_Female_03.mid.glb |
| business-female-04.glb | Business_Female_04.mid.glb |
| female-adult-02.glb | Female_Adult_02.mid.glb |
| female-adult-04.glb | Female_Adult_04.mid.glb |
| female-adult-05.glb | Female_Adult_05.mid.glb |
| female-adult-08.glb | Female_Adult_08.mid.glb |
| female-adult-09.glb | Female_Adult_09.mid.glb |
| female-adult-11.glb | Female_Adult_11.mid.glb |
| female-adult-12.glb | Female_Adult_12.mid.glb |
| female-adult-13.glb | Female_Adult_13.mid.glb |
| female-adult-14.glb | Female_Adult_14.mid.glb |
| female-adult-15.glb | Female_Adult_15.mid.glb |
| female-adult-17.glb | Female_Adult_17.mid.glb |
| business-male-01.glb | Business_Male_01.mid.glb |
| business-male-02.glb | Business_Male_02.mid.glb |
| business-male-03.glb | Business_Male_03.mid.glb |
| business-male-05.glb | Business_Male_05.mid.glb |
| business-male-06.glb | Business_Male_06.mid.glb |
| business-male-07.glb | Business_Male_07.mid.glb |
| male-adult-01.glb | Male_Adult_01.mid.glb |
| male-adult-02.glb | Male_Adult_02.mid.glb |
| male-adult-03.glb | Male_Adult_03.mid.glb |
| male-adult-04.glb | Male_Adult_04.mid.glb |
| male-adult-08.glb | Male_Adult_08.mid.glb |
| male-adult-09.glb | Male_Adult_09.mid.glb |
| male-adult-12.glb | Male_Adult_12.mid.glb |
| male-adult-13.glb | Male_Adult_13.mid.glb |
| male-adult-16.glb | Male_Adult_16.mid.glb |
| anims-female.glb | rocketbox-anims-female.glb |
| anims-male.glb | rocketbox-anims-male.glb |

## Portrety

Obrazki w wyborze postaci (`portraits/*.webp`, 160×200) są wyrenderowane z tych modeli, żeby profil nie ściągał wszystkich plików GLB. Po dodaniu postaci trzeba je zrobić na nowo: uruchomić `npm run dev`, w konsoli przeglądarki na stronie aplikacji wykonać

```js
const { CHARACTERS } = await import('/src/scene/assets.ts')
const { portrait } = await import('/src/scene/portraits.ts')
for (const n of CHARACTERS) { const a = document.createElement('a'); a.href = await portrait(n); a.download = `${n}.png`; a.click() }
```

a pobrane pliki PNG zmniejszyć do 160×200 i zapisać jako WebP pod tą samą nazwą.

Projekt nie jest powiązany z Microsoftem ani przez niego wspierany.
