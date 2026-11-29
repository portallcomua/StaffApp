(function(){
  'use strict';
  let role = 'manager', token = '', guardName = '', stream = null;
  let employees = [], vehicles = [], capturedPhotos = [], recognized = [];
  let deferredPrompt = null, ocrWorkerPromise = null, faceReady = false;

  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const FACE_MODEL_URL = 'https://cdn.jsdelivr.net/npm/face-api.js@0.22.2/weights';
  const FACE_MATCH_MARGIN = 0.055;
  const FACE_THRESHOLD_MIN = 0.35;
  const FACE_THRESHOLD_MAX = 0.60;
  const OCR_PLATE_LETTERS = 'ABCEHIKMOPTX';
  const OCR_CYRILLIC_MAP = { А:'A',В:'B',Е:'E',І:'I',К:'K',М:'M',Н:'H',О:'O',Р:'P',С:'C',Т:'T',Х:'X' };
  const UA_PLATE_LETTERS = 'АВЕІКМНОРСТХ';
  const LATIN_PLATE_MAP = { A:'А',B:'В',C:'С',E:'Е',H:'Н',I:'І',K:'К',M:'М',O:'О',P:'Р',T:'Т',X:'Х' };

  function escHtml(str) {
    return String(str || '').replace(/[&<>"']/g, m => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[m]));
  }

  function toast(m) {
    const t = document.createElement('div');
    t.className = 'sa-toast';
    t.textContent = m;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 3400);
  }

  function api(path, opts = {}) {
    opts.headers = Object.assign({ 'Content-Type': 'application/json', 'X-StaffApp-Token': token }, opts.headers || {});
    return fetch(STAFFAPP.api + path, opts).then(async r => {
      const txt = await r.text();
      try { return JSON.parse(txt); }
      catch (e) { throw new Error('API не повернув JSON: ' + txt.slice(0, 180)); }
    });
  }

  function debug(m) {
    const d = $('#sa-debug');
    if (d) d.textContent += new Date().toLocaleTimeString() + ' ' + m + '\n';
  }

  async function loadFace() {
    try {
      if (!window.faceapi) throw new Error('face-api не завантажився');
      const useSsd = STAFFAPP.faceDetector !== 'tiny';
      await Promise.all([
        useSsd ? faceapi.nets.ssdMobilenetv1.loadFromUri(FACE_MODEL_URL) : faceapi.nets.tinyFaceDetector.loadFromUri(FACE_MODEL_URL),
        faceapi.nets.faceLandmark68Net.loadFromUri(FACE_MODEL_URL),
        faceapi.nets.faceRecognitionNet.loadFromUri(FACE_MODEL_URL),
      ]);
      faceReady = true;
      debug('FaceAPI OK (' + (useSsd ? 'SSD MobileNet v1' : 'TinyFaceDetector') + ')');
    } catch (e) {
      faceReady = false;
      debug('FaceAPI ERROR: ' + e.message);
      toast('Модель облич не завантажилась: ' + e.message);
    }
  }

  function getFaceDetectorOptions() {
    if (STAFFAPP.faceDetector !== 'tiny' && faceapi.nets.ssdMobilenetv1 && faceapi.nets.ssdMobilenetv1.isLoaded) {
      return new faceapi.SsdMobilenetv1Options({ minConfidence: 0.62 });
    }
    return new faceapi.TinyFaceDetectorOptions({ inputSize: 512, scoreThreshold: 0.55 });
  }

  function render() {
    if (!STAFFAPP.licenseActive) {
      document.getElementById('staffapp-root').innerHTML =
        '<div class="sa-screen active"><div class="sa-login">' +
        '<div class="staffapp-logo">StaffApp КПП</div>' +
        '<div class="sa-sub">' + escHtml(STAFFAPP.company) + '</div>' +
        '<div class="sa-card" style="border-color:#ef4444"><b>Ліцензія не активна</b><br><br>' +
        escHtml(STAFFAPP.licenseStatus || 'Потрібна активація Freemius') +
        '<br><br>Перейдіть у WordPress → StaffApp → Freemius для активації.</div></div></div>';
      return;
    }

    document.getElementById('staffapp-root').innerHTML = `
      <div id="login" class="sa-screen active">
        <div class="sa-login">
          <div class="staffapp-logo">StaffApp КПП</div>
          <div class="sa-sub">${escHtml(STAFFAPP.company)}</div>
          <div class="sa-tabs">
            <button class="sa-tab active" data-role="manager">Керівник</button>
            <button class="sa-tab" data-role="guard">Охоронець</button>
          </div>
          <input id="loginPwd" type="password" class="sa-input" placeholder="Пароль">
          <button id="loginBtn" class="sa-btn green" style="width:100%">Увійти</button>
        </div>
      </div>

      <div id="manager" class="sa-screen">
        <div class="sa-top">
          <div><div class="sa-title">StaffApp КПП</div><div class="sa-sub">Керівник</div></div>
          <button class="sa-btn gray" data-logout>Вийти</button>
        </div>
        <div class="sa-nav">
          <button class="sa-btn" data-tab="m-add">+ Працівник</button>
          <button class="sa-btn" data-tab="m-emps">Працівники</button>
          <button class="sa-btn" data-tab="m-transport">Транспорт</button>
          <button class="sa-btn" data-tab="m-journal">Журнал</button>
          <button class="sa-btn" data-tab="m-guards">Охоронці</button>
          <button class="sa-btn orange" id="pwaBtnMgr">Ярлик</button>
        </div>
        <div id="m-add" class="sa-panel active">
          <div class="sa-card">
            <div class="sa-card-title">Новий працівник (до 5 еталонних фото)</div>
            <input id="empPib" class="sa-input" placeholder="ПІБ">
            <input id="empPos" class="sa-input" placeholder="Посада">
            <input id="empDate" class="sa-input" type="date">
            <div class="sa-camera"><video id="addVideo" autoplay muted playsinline></video><div class="sa-face-guide"></div></div>
            <canvas id="addCanvas" style="display:none"></canvas>
            <div id="photoStrip" class="sa-photos"></div>
            <div class="sa-row">
              <button class="sa-btn" id="captureBtn">Додати фото</button>
              <button class="sa-btn gray" id="clearPhotos">Очистити</button>
              <button class="sa-btn green" id="saveEmp">Зберегти працівника</button>
            </div>
          </div>
        </div>
        <div id="m-emps" class="sa-panel">
          <div class="sa-row" style="margin-bottom:12px">
            <button class="sa-btn" id="refreshEmps">Оновити</button>
            <button class="sa-btn green" id="exportEmps">Експорт CSV</button>
          </div>
          <div id="empList" class="sa-list"></div>
        </div>
        <div id="m-transport" class="sa-panel">
          <div class="sa-card"><div class="sa-card-title">Транспорт / Вагова</div>${vehicleForm('m')}</div>
          <div class="sa-row">
            <button class="sa-btn" id="mSearchVehicle">Знайти</button>
            <button class="sa-btn green" id="mSaveVehicle">Зберегти авто</button>
            <button class="sa-btn orange" id="mOcrVehicle">ANPR номера</button>
            <button class="sa-btn green" id="mVehicleIn">Заїзд</button>
            <button class="sa-btn red" id="mVehicleOut">Виїзд</button>
          </div>
          <div class="sa-card">
            <div class="sa-card-title">Камера номера (наведіть номер у рамку)</div>
            <div class="sa-camera"><video id="mVehicleVideo" autoplay muted playsinline></video><div class="sa-roi-box"></div></div>
            <canvas id="mVehicleCanvas" style="display:none"></canvas>
          </div>
        </div>
        <div id="m-journal" class="sa-panel">
          <input id="journalDate" type="date" class="sa-input">
          <div class="sa-row">
            <button class="sa-btn" id="loadJournal">Журнал працівників</button>
            <button class="sa-btn" id="loadVJournal">Журнал авто</button>
            <button class="sa-btn green" id="exportAtt">Експорт прихід/вихід</button>
            <button class="sa-btn green" id="exportVLog">Експорт авто</button>
          </div>
          <div id="journalBox"></div>
        </div>
        <div id="m-guards" class="sa-panel">
          <div class="sa-card">
            <div class="sa-card-title">Додати охоронця</div>
            <input id="guardNewName" class="sa-input" placeholder="ПІБ охоронця">
            <input id="guardNewPwd" class="sa-input" type="password" placeholder="Пароль">
            <button class="sa-btn green" id="addGuard">Додати</button>
          </div>
          <div id="guardsList"></div>
        </div>
      </div>

      <div id="guard" class="sa-screen">
        <div class="sa-top">
          <div><div class="sa-title">StaffApp КПП</div><div id="guardTop" class="sa-sub">Охоронець</div></div>
          <button class="sa-btn gray" data-logout>Вийти</button>
        </div>
        <div class="sa-nav">
          <button class="sa-btn" data-tab="g-face">Працівники</button>
          <button class="sa-btn" data-tab="g-transport">Транспорт</button>
          <button class="sa-btn" data-tab="g-today">Сьогодні</button>
        </div>
        <div id="g-face" class="sa-panel active">
          <div class="sa-card">
            <div class="sa-card-title">Розпізнавання облич</div>
            <div class="sa-camera"><video id="guardVideo" autoplay muted playsinline></video><div class="sa-face-guide"></div></div>
            <canvas id="guardCanvas" style="display:none"></canvas>
            <button class="sa-btn" id="scanFace" style="width:100%;margin-top:12px">Розпізнати обличчя</button>
            <div id="faceResult" class="sa-result"></div>
            <div id="faceActions" class="sa-row" style="display:none">
              <button class="sa-btn green" id="faceIn">Прийшов</button>
              <button class="sa-btn red" id="faceOut">Пішов</button>
            </div>
          </div>
        </div>
        <div id="g-transport" class="sa-panel">
          <div class="sa-card"><div class="sa-card-title">Транспорт</div>${vehicleForm('g')}</div>
          <div class="sa-row">
            <button class="sa-btn" id="gSearchVehicle">Знайти</button>
            <button class="sa-btn green" id="gSaveVehicle">Зберегти авто</button>
            <button class="sa-btn orange" id="gOcrVehicle">ANPR номера</button>
            <button class="sa-btn green" id="gVehicleIn">Заїзд</button>
            <button class="sa-btn red" id="gVehicleOut">Виїзд</button>
          </div>
          <div class="sa-card">
            <div class="sa-card-title">Камера номера (наведіть номер у рамку)</div>
            <div class="sa-camera"><video id="gVehicleVideo" autoplay muted playsinline></video><div class="sa-roi-box"></div></div>
            <canvas id="gVehicleCanvas" style="display:none"></canvas>
          </div>
        </div>
        <div id="g-today" class="sa-panel">
          <button class="sa-btn" id="guardToday">Оновити сьогодні</button>
          <div id="guardTodayBox"></div>
        </div>
      </div>
    `;
    bind();
  }

  function vehicleForm(p) {
    return `
      <label class="sa-field-label" for="${p}Plate">Номер авто</label>
      <input id="${p}Plate" class="sa-input sa-mask-input" maxlength="10" placeholder="АА 4444 ББ">
      <div id="${p}PlateError" class="sa-field-error">Формат: АА 4444 ББ</div>
      <label class="sa-field-label" for="${p}Trailer">Номер причепа</label>
      <input id="${p}Trailer" class="sa-input sa-mask-input" maxlength="10" placeholder="АА 4444 ББ">
      <div id="${p}TrailerError" class="sa-field-error">Формат причепа: АА 4444 ББ</div>
      <input id="${p}Brand" class="sa-input" placeholder="Марка авто">
      <input id="${p}Company" class="sa-input" placeholder="Фірма">
      <input id="${p}Driver" class="sa-input" placeholder="Водій">
      <label class="sa-field-label" for="${p}Phone">Телефон водія</label>
      <div class="sa-row sa-phone-row">
        <input id="${p}Phone" class="sa-input sa-mask-input" type="tel" maxlength="17" style="flex:1" placeholder="+380 00 000 00 00">
        <a id="${p}PhoneCall" class="sa-btn green sa-phone-call is-disabled" href="#">Подзвонити</a>
      </div>
      <div id="${p}PhoneError" class="sa-field-error">Український номер: +380 00 000 00 00</div>
      <input id="${p}Cargo" class="sa-input" list="${p}CargoList" placeholder="Вантаж">
      <datalist id="${p}CargoList"></datalist>
      <div class="sa-row">
        <input id="${p}Gross" class="sa-input" type="number" step="0.01" min="0" style="flex:1" placeholder="Брутто">
        <input id="${p}Tare" class="sa-input" type="number" step="0.01" min="0" style="flex:1" placeholder="Тара">
        <input id="${p}Net" class="sa-input" type="number" step="0.01" min="0" readonly style="flex:1" placeholder="Нетто (авто)">
      </div>
      <textarea id="${p}Notes" class="sa-textarea" placeholder="Нотатки"></textarea>
    `;
  }

  function bind() {
    $$('.sa-tab').forEach(b => b.onclick = () => { role = b.dataset.role; $$('.sa-tab').forEach(x => x.classList.remove('active')); b.classList.add('active'); });
    if ($('#loginBtn')) $('#loginBtn').onclick = login;
    if ($('#loginPwd')) $('#loginPwd').onkeydown = e => { if (e.key === 'Enter') login(); };
    $$('[data-logout]').forEach(b => b.onclick = logout);
    $$('[data-tab]').forEach(b => b.onclick = () => showPanel(b.dataset.tab));
    if ($('#pwaBtnMgr')) $('#pwaBtnMgr').onclick = installPwa;
    if ($('#empDate')) $('#empDate').value = new Date().toISOString().slice(0, 10);
    if ($('#journalDate')) $('#journalDate').value = new Date().toISOString().slice(0, 10);
    if ($('#captureBtn')) $('#captureBtn').onclick = capturePhoto;
    if ($('#clearPhotos')) $('#clearPhotos').onclick = () => { capturedPhotos = []; renderPhotoStrip(); };
    if ($('#saveEmp')) $('#saveEmp').onclick = saveEmployee;
    if ($('#refreshEmps')) $('#refreshEmps').onclick = loadEmployees;
    if ($('#exportEmps')) $('#exportEmps').onclick = () => location.href = STAFFAPP.api + '/export/employees?token=' + encodeURIComponent(token);
    if ($('#scanFace')) $('#scanFace').onclick = scanFace;
    if ($('#faceIn')) $('#faceIn').onclick = () => markFaces('in');
    if ($('#faceOut')) $('#faceOut').onclick = () => markFaces('out');
    if ($('#loadJournal')) $('#loadJournal').onclick = loadJournal;
    if ($('#loadVJournal')) $('#loadVJournal').onclick = loadVehicleJournal;
    if ($('#exportAtt')) $('#exportAtt').onclick = () => location.href = STAFFAPP.api + '/export/attendance?date=' + $('#journalDate').value + '&token=' + encodeURIComponent(token);
    if ($('#exportVLog')) $('#exportVLog').onclick = () => location.href = STAFFAPP.api + '/export/vehicle_logs?date=' + $('#journalDate').value + '&token=' + encodeURIComponent(token);
    if ($('#addGuard')) $('#addGuard').onclick = addGuard;
    if ($('#guardToday')) $('#guardToday').onclick = guardToday;
    ['m', 'g'].forEach(p => {
      if ($('#' + p + 'SearchVehicle')) $('#' + p + 'SearchVehicle').onclick = () => searchVehicle(p, true);
      if ($('#' + p + 'SaveVehicle')) $('#' + p + 'SaveVehicle').onclick = () => saveVehicle(p);
      if ($('#' + p + 'OcrVehicle')) $('#' + p + 'OcrVehicle').onclick = () => ocrVehicle(p);
      if ($('#' + p + 'VehicleIn')) $('#' + p + 'VehicleIn').onclick = () => logVehicle(p, 'in');
      if ($('#' + p + 'VehicleOut')) $('#' + p + 'VehicleOut').onclick = () => logVehicle(p, 'out');
      bindVehicleForm(p);
    });
  }

  async function login() {
    const pwd = $('#loginPwd').value;
    const d = await fetch(STAFFAPP.api + '/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role, password: pwd })
    }).then(r => r.json());
    if (!d.success) { toast('Невірний пароль'); return; }
    token = d.token; guardName = d.name;
    $('#login').classList.remove('active');
    if (d.role === 'manager') {
      $('#manager').classList.add('active');
      await loadEmployees(); await loadGuards(); await ensureVehiclesLoaded();
      await startCamera('addVideo');
    } else {
      $('#guard').classList.add('active');
      $('#guardTop').textContent = d.name;
      await loadEmployees(); await ensureVehiclesLoaded();
      await startCamera('guardVideo'); await guardToday();
    }
  }

  function logout() { stopCamera(); token = ''; recognized = []; render(); loadFace(); }

  async function showPanel(id) {
    $$('.sa-panel').forEach(p => p.classList.remove('active'));
    const el = $('#' + id);
    if (el) el.classList.add('active');
    stopCamera();
    if (id === 'm-add') await startCamera('addVideo');
    if (id === 'm-transport') await startCamera('mVehicleVideo');
    if (id === 'g-face') await startCamera('guardVideo');
    if (id === 'g-transport') await startCamera('gVehicleVideo');
    if (id === 'm-emps') loadEmployees();
    if (id === 'm-guards') loadGuards();
    if (id === 'g-today') guardToday();
  }

  async function startCamera(id) {
    const v = $('#' + id);
    if (!v) return;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      v.srcObject = s; stream = s;
    } catch (e) {
      toast('Камера недоступна: ' + e.message);
    }
  }

  function stopCamera() {
    $$('video').forEach(v => { const s = v.srcObject; if (s) s.getTracks().forEach(t => t.stop()); v.srcObject = null; });
    stream = null;
  }

  function captureFrom(videoId, canvasId, max = 1600, quality = 0.92) {
    const v = $('#' + videoId), c = $('#' + canvasId);
    if (!v || !v.videoWidth) { toast('Камера ще не готова'); return null; }
    let w = v.videoWidth, h = v.videoHeight;
    if (w > max) { h = Math.round(h * max / w); w = max; }
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(v, 0, 0, w, h);
    return c.toDataURL('image/jpeg', quality);
  }

  function capturePhoto() {
    if (capturedPhotos.length >= 5) { toast('Максимум 5 фото'); return; }
    const img = captureFrom('addVideo', 'addCanvas');
    if (img) { capturedPhotos.push(img); renderPhotoStrip(); toast('Фото додано'); }
  }

  function renderPhotoStrip() {
    $('#photoStrip').innerHTML = capturedPhotos.map(p => '<img class="sa-photo" src="' + p + '">').join('');
  }

  async function uploadPhoto(data) {
    const r = await api('/upload_photo', { method: 'POST', body: JSON.stringify({ photo: data }) });
    if (!r.success) throw new Error(r.error || 'Фото не завантажено');
    return r.filename;
  }

  async function descriptorFrom(data) {
    if (!faceReady) throw new Error('модель розпізнавання не готова');
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('не вдалося відкрити фото')); i.src = data; });
    const dets = await faceapi.detectAllFaces(img, getFaceDetectorOptions()).withFaceLandmarks().withFaceDescriptors();
    if (!dets.length) throw new Error('обличчя не знайдено');
    if (dets.length !== 1) throw new Error('на фото має бути рівно одне обличчя');
    if (dets[0].detection.score < 0.68) throw new Error('обличчя розпізнано нечітко');
    if (Math.min(dets[0].detection.box.width, dets[0].detection.box.height) < 95) throw new Error('обличчя замале');
    const le = dets[0].landmarks.getLeftEye(), re = dets[0].landmarks.getRightEye();
    const lx = le.reduce((s,p)=>s+p.x,0)/le.length, ly = le.reduce((s,p)=>s+p.y,0)/le.length;
    const rx = re.reduce((s,p)=>s+p.x,0)/re.length, ry = re.reduce((s,p)=>s+p.y,0)/re.length;
    if (Math.abs(Math.atan2(ry - ly, rx - lx) * 180 / Math.PI) > 15) throw new Error('тримайте голову рівно');
    return Array.from(dets[0].descriptor);
  }

  async function saveEmployee() {
    const pib = $('#empPib').value.trim(), pos = $('#empPos').value.trim(), date = $('#empDate').value;
    const btn = $('#saveEmp');
    if (!pib || !pos) { toast('ПІБ і посада обов’язкові'); return; }
    if (!capturedPhotos.length) { toast('Додай хоча б одне фото'); return; }
    if (btn) { btn.disabled = true; btn.textContent = 'Збереження...'; }
    try {
      const files = [], desc = [], validPhotos = [];
      for (let i = 0; i < capturedPhotos.length; i++) {
        try { validPhotos.push({ photo: capturedPhotos[i], descriptor: await descriptorFrom(capturedPhotos[i]) }); }
        catch (e) { debug('Пропущено фото ' + (i + 1) + ': ' + e.message); }
      }
      if (!validPhotos.length) { toast('Жодне фото не пройшло перевірку якості.'); return; }
      for (const item of validPhotos) { files.push(await uploadPhoto(item.photo)); desc.push(item.descriptor); }
      const r = await api('/employee', { method: 'POST', body: JSON.stringify({ pib, posada: pos, date_in: date, main_photo: files[0], photos: files, descriptors: desc }) });
      if (r && r.success) {
        toast('Працівника додано: ' + pib);
        capturedPhotos = []; renderPhotoStrip(); $('#empPib').value = ''; $('#empPos').value = '';
        await loadEmployees(); showPanel('m-emps');
      } else toast('Помилка додавання');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Зберегти працівника'; }
    }
  }

  async function loadEmployees() { employees = await api('/employees'); renderEmployees(); }
  function renderEmployees() {
    const el = $('#empList'); if (!el) return;
    if (!employees.length) { el.innerHTML = '<div class="sa-card">Немає працівників</div>'; return; }
    el.innerHTML = employees.map(e =>
      '<div class="sa-item"><img class="sa-avatar" src="' + escHtml(e.main_photo || '') + '">' +
      '<div class="sa-grow"><div class="sa-name">' + escHtml(e.pib) + ' <span class="sa-badge ' + (e.fired == 1 ? 'bad' : 'ok') + '">' + (e.fired == 1 ? 'Звільнений' : 'Працює') + '</span></div>' +
      '<div class="sa-small">' + escHtml(e.posada) + '</div></div>' +
      '<button class="sa-btn ' + (e.fired == 1 ? 'green' : 'red') + '" onclick="StaffAppUI.fireRestore(' + Number(e.id) + ',' + (e.fired == 1) + ')">' + (e.fired == 1 ? 'Відновити' : 'Звільнити') + '</button>' +
      '<button class="sa-btn orange" onclick="StaffAppUI.delEmp(' + Number(e.id) + ')">Видалити</button></div>'
    ).join('');
  }

  function faceThreshold() {
    const v = Number(STAFFAPP.threshold);
    return Number.isFinite(v) ? Math.min(FACE_THRESHOLD_MAX, Math.max(FACE_THRESHOLD_MIN, v)) : 0.46;
  }

  function computeCentroid(descriptors) {
    const c = new Float32Array(128);
    for (const d of descriptors) for (let i = 0; i < 128; i++) c[i] += d[i];
    for (let i = 0; i < 128; i++) c[i] /= descriptors.length;
    return c;
  }

  function matchFace(descriptor) {
    const thr = faceThreshold(), active = [], fired = [];
    for (const emp of employees) {
      if (!Array.isArray(emp.descriptors)) continue;
      const valid = emp.descriptors.filter(d => Array.isArray(d) && d.length === 128 && d.every(Number.isFinite));
      if (!valid.length) continue;
      const dists = valid.map(d => faceapi.euclideanDistance(descriptor, new Float32Array(d))).sort((a, b) => a - b);
      const top2 = dists.length > 1 ? (dists[0] + dists[1]) / 2 : dists[0];
      const score = 0.6 * top2 + 0.4 * faceapi.euclideanDistance(descriptor, computeCentroid(valid));
      (emp.fired == 1 ? fired : active).push({ employee: emp, distance: score });
    }
    active.sort((a, b) => a.distance - b.distance);
    fired.sort((a, b) => a.distance - b.distance);
    if (active[0] && active[0].distance < thr) {
      if (active[1] && active[1].distance - active[0].distance < FACE_MATCH_MARGIN) return { pib: 'Неоднозначний збіг', unknown: true, ambiguous: true };
      return Object.assign({}, active[0].employee, { distance: active[0].distance });
    }
    if (fired[0] && fired[0].distance < thr) return Object.assign({}, fired[0].employee, { distance: fired[0].distance });
    return { pib: 'Невідомий', unknown: true };
  }

  async function scanFace() {
    if (!faceReady) { toast('Модель облич ще завантажується'); return; }
    const btn = $('#scanFace'); if (btn) btn.disabled = true;
    try {
      if (!employees.length) await loadEmployees();
      const img = captureFrom('guardVideo', 'guardCanvas'); if (!img) return;
      const dets = await faceapi.detectAllFaces($('#guardCanvas'), getFaceDetectorOptions()).withFaceLandmarks().withFaceDescriptors();
      if (!dets.length) { toast('Обличчя не знайдено — покращіть освітлення'); return; }
      recognized = dets.map(det => matchFace(det.descriptor));
      renderFaceResult();
    } finally { if (btn) btn.disabled = false; }
  }

  function renderFaceResult() {
    const box = $('#faceResult');
    box.className = 'sa-result show ' + (recognized.some(x => x.unknown) ? 'bad' : 'ok');
    box.innerHTML = recognized.map((e, i) =>
      '<label class="sa-item"><input type="checkbox" data-face="' + i + '" ' + (e.unknown || e.fired == 1 ? 'disabled' : 'checked') + '>' +
      '<div class="sa-grow"><div><b>' + escHtml(e.pib) + '</b></div><div class="sa-small">' +
      (e.ambiguous ? 'Неоднозначний збіг' : e.unknown ? 'Не знайдено в базі' : escHtml(e.posada) + ' · ' + (e.fired == 1 ? 'Звільнений' : 'dist ' + (e.distance || 0).toFixed(3))) +
      '</div></div></label>'
    ).join('');
    $('#faceActions').style.display = recognized.some(x => !x.unknown && x.fired != 1) ? 'flex' : 'none';
  }

  async function markFaces(type) {
    const boxes = $$('[data-face]:checked');
    for (const b of boxes) {
      const e = recognized[+b.dataset.face];
      await api('/attendance', { method: 'POST', body: JSON.stringify({ emp_id: e.id, emp_name: e.pib, type }) });
    }
    toast(type === 'in' ? 'Прихід зафіксовано' : 'Вихід зафіксовано');
    await guardToday();
  }

  function toUaPlateLetter(ch) { ch = String(ch || '').toUpperCase(); return LATIN_PLATE_MAP[ch] || ch; }
  function plateChars(v) {
    let out = '';
    for (const orig of String(v || '').toUpperCase()) {
      const ch = toUaPlateLetter(orig), pos = out.length;
      if (pos < 2 || pos >= 6) { if (UA_PLATE_LETTERS.includes(ch)) out += ch; }
      else if (/\d/.test(ch)) out += ch;
      if (out.length >= 8) break;
    }
    return out;
  }
  function formatPlate(v) { const r = plateChars(v); return [r.slice(0, 2), r.slice(2, 6), r.slice(6, 8)].filter(Boolean).join(' '); }
  function isValidPlate(v) { return /^[АВЕІКМНОРСТХ]{2} \d{4} [АВЕІКМНОРСТХ]{2}$/u.test(String(v || '')); }
  function nationalPhoneDigits(v) { let d = String(v || '').replace(/\D/g, ''); if (d.startsWith('380')) d = d.slice(3); else if (d.startsWith('0')) d = d.slice(1); return d.slice(0, 9); }
  function formatPhone(v) { const d = nationalPhoneDigits(v); if (!d) return ''; return '+380 ' + d.slice(0,2) + (d.length>2?' '+d.slice(2,5):'') + (d.length>5?' '+d.slice(5,7):'') + (d.length>7?' '+d.slice(7,9):''); }
  function isValidPhone(v) { return /^\+380 \d{2} \d{3} \d{2} \d{2}$/.test(String(v || '')); }
  function calculateNet(p) { const g = parseFloat($('#'+p+'Gross').value||0), t = parseFloat($('#'+p+'Tare').value||0), n = (g>0&&t>0)?Math.max(0,g-t):0; $('#'+p+'Net').value = n ? n.toFixed(2) : ''; return n; }

  function bindVehicleForm(p) {
    const plate = $('#'+p+'Plate'), trailer = $('#'+p+'Trailer'), phone = $('#'+p+'Phone'), gross = $('#'+p+'Gross'), tare = $('#'+p+'Tare');
    if (plate) plate.addEventListener('input', () => { plate.value = formatPlate(plate.value); if (isValidPlate(plate.value)) searchVehicle(p, false); });
    if (trailer) trailer.addEventListener('input', () => { trailer.value = formatPlate(trailer.value); });
    if (phone) phone.addEventListener('input', () => { phone.value = formatPhone(phone.value); });
    if (gross) gross.oninput = () => calculateNet(p);
    if (tare) tare.oninput = () => calculateNet(p);
  }

  function vehicleData(p) {
    const g = parseFloat($('#'+p+'Gross').value||0), t = parseFloat($('#'+p+'Tare').value||0), n = calculateNet(p);
    return {
      number_plate: formatPlate($('#'+p+'Plate').value), trailer_plate: formatPlate($('#'+p+'Trailer').value),
      brand: $('#'+p+'Brand').value, company: $('#'+p+'Company').value, driver: $('#'+p+'Driver').value,
      phone: formatPhone($('#'+p+'Phone').value), cargo: $('#'+p+'Cargo').value, gross: g, tare: t, net: n, notes: $('#'+p+'Notes').value
    };
  }

  function fillVehicle(p, v) {
    $('#'+p+'Plate').value = formatPlate(v.number_plate || '');
    $('#'+p+'Trailer').value = formatPlate(v.trailer_plate || '');
    $('#'+p+'Brand').value = v.brand || '';
    $('#'+p+'Company').value = v.company || '';
    $('#'+p+'Driver').value = v.driver || '';
    $('#'+p+'Phone').value = formatPhone(v.phone || '');
    $('#'+p+'Cargo').value = v.cargo || '';
    $('#'+p+'Notes').value = v.notes || '';
    const lw = v.last_log || {};
    $('#'+p+'Gross').value = lw.gross || ''; $('#'+p+'Tare').value = lw.tare || '';
    calculateNet(p);
  }

  async function ensureVehiclesLoaded() { if (!vehicles.length) vehicles = await api('/vehicles'); }
  async function searchVehicle(p, showNotFound = true) {
    const q = plateChars($('#'+p+'Plate').value);
    if (!q) return null;
    const r = await api('/vehicles?q=' + encodeURIComponent(q));
    if (r.length) { fillVehicle(p, r[0]); toast('Авто знайдено'); return r[0]; }
    if (showNotFound) toast('Авто не знайдено');
    return null;
  }
  async function saveVehicle(p) {
    const r = await api('/vehicle', { method: 'POST', body: JSON.stringify(vehicleData(p)) });
    toast(r.success ? 'Авто збережено' : ('Помилка: ' + (r.error || 'невідома')));
  }
  async function logVehicle(p, event_type) {
    const d = vehicleData(p); d.event_type = event_type;
    const r = await api('/vehicle/log', { method: 'POST', body: JSON.stringify(d) });
    if (r.success) { $('#'+p+'Net').value = r.net ? r.net.toFixed(2) : ''; toast(event_type === 'in' ? 'Заїзд зафіксовано' : 'Виїзд зафіксовано'); }
    else toast('Помилка журналу');
  }

  function ocrPlateCandidates(text) {
    const compact = Array.from(String(text || '').toUpperCase(), ch => OCR_CYRILLIC_MAP[ch] || ch).join('').replace(/[^A-Z0-9]/g, '');
    const found = new Set();
    for (let i = 0; i <= compact.length - 8; i++) {
      const chars = compact.slice(i, i + 8).split('');
      for (const pos of [0,1,6,7]) chars[pos] = ({ 0:'O',1:'I',5:'S',8:'B' })[chars[pos]] || chars[pos];
      for (const pos of [2,3,4,5]) chars[pos] = ({ O:'0',Q:'0',D:'0',I:'1',L:'1',Z:'2',S:'5',B:'8',G:'6',T:'7',A:'4' })[chars[pos]] || chars[pos];
      const plate = chars.join('');
      if (OCR_PLATE_LETTERS.includes(plate[0]) && OCR_PLATE_LETTERS.includes(plate[1]) && /^\d{4}$/.test(plate.slice(2,6)) && OCR_PLATE_LETTERS.includes(plate[6]) && OCR_PLATE_LETTERS.includes(plate[7])) found.add(plate);
    }
    return Array.from(found);
  }

  async function enhanceOcrROI(dataUrl, cropCenter = true) {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Помилка кадру')); i.src = dataUrl; });
    const sx = cropCenter ? Math.round(img.width * 0.15) : 0, sy = cropCenter ? Math.round(img.height * 0.25) : 0;
    const sw = cropCenter ? Math.round(img.width * 0.70) : img.width, sh = cropCenter ? Math.round(img.height * 0.50) : img.height;
    const scale = Math.min(2.0, 1800 / Math.max(sw, sh)), canvas = document.createElement('canvas');
    canvas.width = Math.round(sw * scale); canvas.height = Math.round(sh * scale);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    const frame = ctx.getImageData(0, 0, canvas.width, canvas.height), d = frame.data;
    let sum = 0; const gray = new Uint8ClampedArray(canvas.width * canvas.height);
    for (let i = 0, px = 0; i < d.length; i += 4, px++) { const g = Math.round(0.299*d[i]+0.587*d[i+1]+0.114*d[i+2]); gray[px] = g; sum += g; }
    const mean = sum / gray.length;
    for (let i = 0, px = 0; i < d.length; i += 4, px++) { const v = gray[px] < mean * 0.88 ? 0 : 255; d[i] = d[i+1] = d[i+2] = v; }
    ctx.putImageData(frame, 0, 0);
    return canvas.toDataURL('image/png');
  }

  async function ocrVehicle(p) {
    const btn = $('#'+p+'OcrVehicle'); if (btn) btn.disabled = true;
    try {
      const rawImg = captureFrom(p+'VehicleVideo', p+'VehicleCanvas', 1600, 0.92);
      if (!rawImg) return;
      if (STAFFAPP.plateProvider && STAFFAPP.plateProvider !== 'local') {
        const cloud = await api('/recognize/plate', { method: 'POST', body: JSON.stringify({ image: rawImg }) });
        if (cloud && cloud.success && cloud.plate) {
          $('#'+p+'Plate').value = cloud.plate;
          toast('Розпізнано (' + cloud.provider + '): ' + cloud.plate);
          await searchVehicle(p, false);
          return;
        }
      }
      if (!ocrWorkerPromise) {
        ocrWorkerPromise = (async () => {
          const w = await Tesseract.createWorker('eng', 1);
          await w.setParameters({ tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', tessedit_pageseg_mode: '7' });
          return w;
        })();
      }
      const worker = await ocrWorkerPromise;
      const roiBin = await enhanceOcrROI(rawImg, true), fullBin = await enhanceOcrROI(rawImg, false);
      const votes = new Map();
      for (const img of [roiBin, rawImg, fullBin]) {
        const res = await worker.recognize(img);
        const weight = (Number(res.data.confidence) || 0) >= 80 ? 2 : 1;
        for (const cand of ocrPlateCandidates(res.data.text)) votes.set(cand, (votes.get(cand) || 0) + weight);
      }
      const ranked = Array.from(votes.entries()).sort((a, b) => b[1] - a[1]);
      if (!ranked.length || ranked[0][1] < 2) { toast('Не вдалося впевнено прочитати номер.'); return; }
      $('#'+p+'Plate').value = formatPlate(ranked[0][0]);
      toast('Розпізнано: ' + $('#'+p+'Plate').value);
      await searchVehicle(p, false);
    } finally { if (btn) btn.disabled = false; }
  }

  async function loadJournal() {
    const r = await api('/attendance?date=' + $('#journalDate').value);
    $('#journalBox').innerHTML = '<table class="sa-table"><tr><th>ПІБ</th><th>Час</th><th>Подія</th><th>Охоронець</th></tr>' +
      r.map(a => '<tr><td>' + escHtml(a.emp_name) + '</td><td>' + escHtml(a.time) + '</td><td>' + (a.type==='in'?'Прийшов':'Пішов') + '</td><td>' + escHtml(a.guard_name||'') + '</td></tr>').join('') + '</table>';
  }
  async function loadVehicleJournal() {
    const r = await api('/vehicle/logs?date=' + $('#journalDate').value);
    $('#journalBox').innerHTML = '<table class="sa-table"><tr><th>Номер</th><th>Фірма</th><th>Брутто</th><th>Тара</th><th>Нетто</th><th>Подія</th><th>Час</th></tr>' +
      r.map(v => '<tr><td>' + escHtml(v.number_plate) + '</td><td>' + escHtml(v.company||'') + '</td><td>' + escHtml(v.gross||'') + '</td><td>' + escHtml(v.tare||'') + '</td><td>' + escHtml(v.net||'') + '</td><td>' + (v.event_type==='in'?'Заїзд':'Виїзд') + '</td><td>' + escHtml(v.time) + '</td></tr>').join('') + '</table>';
  }
  async function guardToday() {
    const date = new Date().toISOString().slice(0, 10);
    const [a, v] = await Promise.all([api('/attendance?date='+date), api('/vehicle/logs?date='+date)]);
    const box = $('#guardTodayBox');
    if (box) box.innerHTML = '<div class="sa-card"><b>Працівники сьогодні:</b> ' + a.length + '</div><div class="sa-card"><b>Транспорт сьогодні:</b> ' + v.length + '</div>';
  }
  async function loadGuards() {
    const r = await api('/guards'), el = $('#guardsList'); if (!el) return;
    el.innerHTML = '<table class="sa-table"><tr><th>ПІБ</th><th>Дії</th></tr>' +
      r.map(g => '<tr><td>' + escHtml(g.name) + '</td><td><input id="gp' + Number(g.id) + '" class="sa-input" type="password" placeholder="Новий пароль"><button class="sa-btn" onclick="StaffAppUI.upGuard(' + Number(g.id) + ')">Змінити</button><button class="sa-btn red" onclick="StaffAppUI.delGuard(' + Number(g.id) + ')">Видалити</button></td></tr>').join('') + '</table>';
  }
  async function addGuard() {
    const name = $('#guardNewName').value, pwd = $('#guardNewPwd').value;
    if (!name || !pwd) { toast('Заповни ПІБ і пароль'); return; }
    await api('/guard', { method: 'POST', body: JSON.stringify({ name, password: pwd }) });
    toast('Охоронця додано'); loadGuards();
  }
  async function installPwa() {
    if (deferredPrompt) { deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; }
    else toast('Chrome → меню → Додати на головний екран');
  }
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; });
  window.StaffAppUI = {
    async fireRestore(id, restore) { await api(restore ? '/restore' : '/fire', { method: 'POST', body: JSON.stringify({ id }) }); loadEmployees(); },
    async delEmp(id) { if (confirm('Видалити працівника?')) { await api('/delete', { method: 'POST', body: JSON.stringify({ id }) }); loadEmployees(); } },
    async upGuard(id) { const p = $('#gp'+id).value; if (p) { await api('/guard/update', { method: 'POST', body: JSON.stringify({ id, password: p }) }); toast('Пароль змінено'); } },
    async delGuard(id) { if (confirm('Видалити охоронця?')) { await api('/guard/delete', { method: 'POST', body: JSON.stringify({ id }) }); loadGuards(); } }
  };

  render(); loadFace();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register(STAFFAPP.pluginUrl + 'pwa/service-worker.js').catch(() => {});
})();
