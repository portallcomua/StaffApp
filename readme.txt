=== StaffApp КПП ===
Contributors: uaserver, portallcomua
Tags: access-control, face-recognition, anpr, weighbridge, pwa, freemius
Requires at least: 6.0
Tested up to: 6.7
Requires PHP: 7.4
Stable tag: 5.1.0
License: GPLv2 or later

WordPress-система КПП: облік робочого часу за розпізнаванням облич, автотранспорт, вагова (Брутто-Тара-Нетто), розпізнавання номерів авто, зовнішні API, оплата через Freemius та автооновлення з GitHub.

== Changelog ==
= 5.1.0 =
* Покращено розпізнавання облич: перехід на SSD MobileNet v1, перевірка кута нахилу голови (<=15°) та освітлення, гібридний матчинг за центроїдом і top-2.
* Покращено локальний OCR номерів: рамка-напрямна ROI, локальна адаптивна бінаризація, 3-прохідне зважене голосування.
* Додано захищений серверний проксі для підключення зовнішніх API (CompreFace, Plate Recognizer, Gemini Vision, AWS Rekognition, Azure Face, OCR.space, OpenALPR).
* Налаштовано інтеграцію оплати та ліцензування через Freemius SDK.
* Реалізовано повноцінне автооновлення плагіна через GitHub Releases API (portallcomua/StaffApp).
