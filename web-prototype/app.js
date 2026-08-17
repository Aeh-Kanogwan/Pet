/* ============================================================
   Pet Health Passport & Emergency Hub — Prototype logic
   ------------------------------------------------------------
   ต่อ backend จริงผ่าน window.API (api.js) แบบ progressive enhancement:
   - STATE.mode === 'live'  -> เรียก API จริง
   - STATE.mode === 'demo'  -> ใช้ข้อมูลจำลองเดิม (backend ไม่ตอบ / กด DEMO)
   ทุก flow มี fallback ไป mock เสมอเมื่อ live ล้มเหลว จึงเปิดไฟล์เดี่ยว ๆ ได้
   ============================================================ */

/* ---------- global state ---------- */
const STATE = {
  mode: 'demo',        // 'live' | 'demo'
  online: null,        // ping backend ได้หรือไม่
  pets: [],
  currentPet: null,
  location: null,      // {lat,lng,fallback}
  sosRequestId: null,
  sosPollTimer: null,
  pendingVaccines: [], // record ที่ OCR สกัดได้ รอผู้ใช้ยืนยัน
  // ---- ฟีเจอร์ใหม่ ----
  diaryPetFilter: null, // กรอง diary ตาม pet (null = ทั้งหมด)
  marketCat: 'all',     // หมวดที่เลือกใน marketplace
  marketQuery: '',      // คำค้นใน marketplace
  marketCurrent: null,  // id ประกาศที่กำลังดู
  commentPost: null,    // id โพสต์ที่กำลังเปิด comment sheet
};

/* กรุ๊ปเลือดอ้างอิง (ใช้เติม dropdown ให้สมจริง) — ใช้ '−' (U+2212) เพื่อความสวยงาม
   API client จะ normalize เป็น '-' ก่อนส่ง backend */
const BLOOD = {
  dog: ['DEA 1.1+','DEA 1.1−','DEA 1.2','DEA 3','DEA 4','DEA 5','DEA 7'],
  cat: ['A','B','AB']
};

/* ---------- tiny DOM helpers ---------- */
const $ = (id) => document.getElementById(id);
function val(id){ const el=$(id); return el ? String(el.value||'').trim() : ''; }
function setText(id, t){ const el=$(id); if(el) el.textContent = t; }
function setHidden(id, h){ const el=$(id); if(el) el.hidden = h; }
function selText(id){ const el=$(id); return el && el.selectedIndex>=0 ? el.options[el.selectedIndex].text : ''; }
const speciesEmoji = (s) => s==='cat' ? '🐈' : '🐕';

function ageText(birth){
  if(!birth) return '—';
  const b = new Date(birth); if(isNaN(b)) return '—';
  const now = new Date();
  let y = now.getFullYear()-b.getFullYear();
  const m = now.getMonth()-b.getMonth();
  if(m<0 || (m===0 && now.getDate()<b.getDate())) y--;
  return (y>=1) ? (y+' ปี') : 'ต่ำกว่า 1 ปี';
}

/* ---------- mode badge ---------- */
function setMode(kind, label){
  const el = $('modeBadge'); if(!el) return;
  el.className = 'mode-badge ' + kind;
  el.textContent = '● ' + label;
}

/* ============================================================
   สลับหน้าจอ + lazy load ต่อหน้า
   ============================================================ */
function go(tab){
  document.querySelectorAll('.screen').forEach(s=>s.classList.remove('active'));
  const target = $('screen-'+tab);
  if(target){
    target.classList.add('active');
    const sc = target.querySelector('.screen-scroll');
    if(sc) sc.scrollTop = 0;
  }
  document.querySelectorAll('.nav-item').forEach(n=>{
    n.classList.toggle('active', n.dataset.nav===tab);
  });
  // ซ่อน bottom nav ตอนอยู่หน้า login
  const phone = document.querySelector('.phone');
  if(phone) phone.classList.toggle('hide-nav', tab==='login');

  // ปิด comment sheet เมื่อออกจากฟีด
  if(tab!=='feed') closeComments();
  // หยุด story timer เมื่อออกจากจอสตอรี่
  if(tab!=='story') stopStoryTimer();

  // เตรียม/โหลดข้อมูลเฉพาะหน้า
  if(tab==='sos') sosGoto('config');
  if(tab==='healthbook'){ resetOCR(); loadVaccines(); }
  if(tab==='map') loadClinics();
  if(tab==='home') renderHome(STATE.currentPet);
  if(tab==='passport') renderPassport(STATE.currentPet);
  if(tab==='more') renderMore();
  if(tab==='diary') loadDiary();
  if(tab==='market') loadMarket();
  if(tab==='feed') loadFeed();
}

/* ---------- Toast ---------- */
let toastTimer;
function toast(msg){
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=>t.classList.remove('show'), 2600);
}

/* ---------- ตัวช่วยเลือกปุ่มในกลุ่มเดียว ---------- */
function pickOne(btn){
  const siblings = btn.parentElement.querySelectorAll('.type-chip, .filter-chip');
  siblings.forEach(b=>b.classList.remove('active'));
  btn.classList.add('active');
}

/* ============================================================
   AUTH — Phone OTP login
   ============================================================ */
async function requestOtp(){
  const phone = val('loginPhone');
  if(!/^\+?\d{9,15}$/.test(phone)){ toast('เบอร์โทรไม่ถูกต้อง'); return; }
  if(STATE.mode!=='live'){
    // ไม่มี backend -> ข้ามเข้าโหมด demo
    toast('ไม่พบเซิร์ฟเวอร์ — เข้าโหมด DEMO');
    useDemo();
    return;
  }
  const btn = $('loginReqBtn'); btn.disabled=true; btn.textContent='กำลังส่ง...';
  try{
    const r = await API.auth.otpRequest(phone);
    setHidden('loginStepPhone', true);
    setHidden('loginStepCode', false);
    if(r && r.dev_code){
      const hint = $('loginDevHint');
      hint.hidden = false;
      hint.textContent = '🔑 โหมด dev: รหัส OTP คือ ' + r.dev_code + ' (กรอกอัตโนมัติให้แล้ว)';
      $('loginCode').value = r.dev_code;
    }
    toast('ส่ง OTP แล้ว');
  }catch(e){
    toast('ขอ OTP ไม่สำเร็จ: ' + e.message);
  }finally{
    btn.disabled=false; btn.textContent='ขอรหัส OTP';
  }
}

async function verifyOtp(){
  const phone = val('loginPhone');
  const code = val('loginCode');
  if(!code){ toast('กรอกรหัส OTP'); return; }
  const btn = $('loginVerifyBtn'); btn.disabled=true; btn.textContent='กำลังตรวจสอบ...';
  try{
    await API.auth.otpVerify(phone, code);
    toast('เข้าสู่ระบบสำเร็จ ✓');
    await afterLogin();
    go('home');
  }catch(e){
    toast('ยืนยันไม่สำเร็จ: ' + e.message);
  }finally{
    btn.disabled=false; btn.textContent='ยืนยันและเข้าสู่ระบบ';
  }
}

function loginBackToPhone(){
  setHidden('loginStepCode', true);
  setHidden('loginStepPhone', false);
  setHidden('loginDevHint', true);
}

function useDemo(){
  STATE.mode = 'demo';
  setMode('demo', 'DEMO');
  toast('เข้าโหมด DEMO (ข้อมูลจำลอง)');
  go('home');
}

function accountMenu(){
  if(API.isAuthed()){
    if(confirm('ออกจากระบบ?')){ API.logout(); STATE.pets=[]; STATE.currentPet=null; go('login'); loginBackToPhone(); }
  }else{
    go('login');
  }
}

async function afterLogin(){
  const phone = val('loginPhone');
  if(phone) setText('greetName', 'คุณ ' + phone);
  await loadPets();
}

/* ============================================================
   PETS — โหลด/แสดงผล
   ============================================================ */
async function loadPets(){
  if(STATE.mode!=='live') return;
  try{
    const r = await API.pets.list();
    STATE.pets = r.pets || [];
    STATE.currentPet = STATE.pets[0] || null;
    if(!STATE.currentPet){
      toast('ยังไม่มีสัตว์เลี้ยง — เพิ่มได้เลย');
    }
    renderPetSwitcher();
    renderHome(STATE.currentPet);
    renderPassport(STATE.currentPet);
  }catch(e){
    toast('โหลดสัตว์เลี้ยงไม่สำเร็จ: ' + e.message);
  }
}

function renderHome(pet){
  if(!pet) return;
  setText('homePetName', pet.name);
  setText('homePetEmoji', speciesEmoji(pet.species));
  setText('homePetSub', [pet.breed, ageText(pet.birth_date)].filter(Boolean).join(' · '));
  setText('homePetBlood', pet.blood_type || '—');
  setText('homePetWeight', pet.weight_kg ? (pet.weight_kg + ' กก.') : '—');
  const chip = $('homeDonorChip');
  if(chip) chip.style.display = pet.is_donor ? '' : 'none';
}

function renderPassport(pet){
  if(!pet) return;
  setText('ppName', pet.name);
  setText('ppPhoto', speciesEmoji(pet.species));
  setText('ppBreed', pet.breed || '—');
  setText('ppSpecies', pet.species==='cat' ? 'แมว' : 'สุนัข');
  setText('ppAge', ageText(pet.birth_date));
  setText('ppBlood', pet.blood_type || '—');
  setText('ppWeight', pet.weight_kg ? (pet.weight_kg + ' กก.') : '—');
  // donor screen blood label ก็อัปเดตตาม
  setText('donorBlood', pet.blood_type || '—');
}

/* ---------- Pet switcher (รองรับหลาย passport) ---------- */
function renderPetSwitcher(){
  const el = $('petSwitcher'); if(!el) return;
  const pets = STATE.pets || [];
  if(pets.length < 1){ el.hidden = true; el.innerHTML = ''; return; }
  el.hidden = false;
  const cur = STATE.currentPet && STATE.currentPet.id;
  el.innerHTML = pets.map(p =>
    '<button class="pet-chip' + (p.id===cur ? ' active' : '') + '" onclick="switchPet(\'' + p.id + '\')">'
    + '<span class="pet-chip-emoji">' + speciesEmoji(p.species) + '</span>'
    + '<span class="pet-chip-name">' + esc(p.name) + '</span></button>'
  ).join('')
  + '<button class="pet-chip add" onclick="startOnboarding()" title="เพิ่มสัตว์เลี้ยง">＋</button>';
}

function switchPet(id){
  const p = (STATE.pets || []).find(x => x.id === id);
  if(!p) return;
  STATE.currentPet = p;
  renderPetSwitcher();
  renderHome(p);
  renderPassport(p);
  // ถ้ากำลังอยู่หน้าที่ผูกกับสัตว์ตัวนั้น โหลดข้อมูลใหม่
  const active = document.querySelector('.screen.active');
  if(active && active.id === 'screen-healthbook') loadVaccines();
  if(active && active.id === 'screen-diary' && typeof loadDiary === 'function') loadDiary();
  toast('สลับไปที่ ' + p.name);
}

/* ============================================================
   ONBOARDING (4 steps) + สร้าง pet จริง
   ============================================================ */
let obStep = 1;
const OB_MAX = 4;
let obSpecies = 'dog';
let obSex = 'male';

function startOnboarding(){
  obStep = 1; obSpecies='dog'; obSex='male';
  updateOB();
  go('onboarding');
}
function updateOB(){
  document.querySelectorAll('.ob-step-view').forEach(v=>{
    v.classList.toggle('active', +v.dataset.step===obStep);
  });
  $('obFill').style.width = (obStep/OB_MAX*100)+'%';
  $('obStepNum').textContent = obStep+'/'+OB_MAX;
  const nextBtn = $('obNext');
  if(obStep===OB_MAX-1) nextBtn.textContent = 'เพิ่มสัตว์เลี้ยง';
  else if(obStep===OB_MAX) nextBtn.textContent = 'ไปที่ Passport';
  else nextBtn.textContent = 'ถัดไป';
}
async function obNext(){
  if(obStep === OB_MAX-1){
    // ขั้นสุดท้ายก่อนจอสำเร็จ -> สร้าง pet
    const ok = await createPetFromForm();
    if(ok === false) return; // live error -> อยู่หน้าเดิม
    obStep++; updateOB();
  } else if(obStep < OB_MAX){
    obStep++; updateOB();
  } else {
    go('passport');
  }
}
function obBack(){
  if(obStep>1){ obStep--; updateOB(); }
  else { go('home'); }
}
function selectType(btn, type){
  pickOne(btn);
  obSpecies = type;
  fillBlood($('obBlood'), type);
}
function pickSex(btn, sex){
  pickOne(btn);
  obSex = sex;
}
function fillBlood(selectEl, type){
  if(!selectEl) return;
  selectEl.innerHTML='';
  const grp = document.createElement('optgroup');
  grp.label = type==='dog' ? 'สุนัข' : 'แมว';
  BLOOD[type].forEach(b=>{
    const o=document.createElement('option'); o.textContent=b; grp.appendChild(o);
  });
  selectEl.appendChild(grp);
}

async function createPetFromForm(){
  const name = val('obName') || 'เพื่อนตัวน้อย';
  const breed = selText('obBreed');
  const weight = parseFloat(val('obWeight'));
  const birth = val('obBirth') || null;
  const bloodDisplay = val('obBlood');
  const blood = API.normBlood(bloodDisplay);
  const allergies = val('obAllergies') || null;

  // อัปเดตจอสำเร็จ (ทำได้ทั้งสองโหมด)
  setText('obSuccessName', name);
  setText('obSuccessSub', [bloodDisplay, breed].filter(Boolean).join(' · '));
  setText('obSuccessEmoji', speciesEmoji(obSpecies));
  const desc = $('obSuccessDesc');
  if(desc) desc.innerHTML = 'Passport ดิจิทัลของ “'+name+'” พร้อมใช้งานแล้ว<br>เราจะแจ้งเตือนวัคซีนให้อัตโนมัติ';

  if(STATE.mode!=='live'){ return true; } // demo

  try{
    const payload = { name, species: obSpecies, breed: breed||null, sex: obSex,
      birth_date: birth, blood_type: blood||null, allergies };
    if(Number.isFinite(weight) && weight>0) payload.weight_kg = weight;
    const r = await API.pets.create(payload);
    // ตั้งค่าผู้บริจาคตาม consent checkbox
    const consent = $('obDonorConsent');
    if(r.pet && consent && consent.checked){
      try{ await API.pets.donor(r.pet.id, { is_donor:true, eligible:true, radius_km:15, available:true }); }catch(_){}
    }
    STATE.currentPet = r.pet;
    STATE.pets.unshift(r.pet);
    renderPetSwitcher();
    renderHome(r.pet); renderPassport(r.pet);
    toast('เพิ่มสัตว์เลี้ยงสำเร็จ ✓');
    return true;
  }catch(e){
    toast('เพิ่มไม่สำเร็จ: ' + e.message);
    return false;
  }
}

/* ============================================================
   HEALTH BOOK / OCR (Human-in-the-loop)
   ============================================================ */
function runOCR(){
  if(STATE.mode==='live'){
    if(!STATE.currentPet){ toast('เพิ่มสัตว์เลี้ยงก่อนสแกนวัคซีน'); return; }
    $('ocrFile').click();   // เปิดตัวเลือกไฟล์ (อยู่ใน user gesture)
    return;
  }
  // ----- DEMO: จำลอง animation เดิม -----
  playScan(()=>{ setHidden('ocrCapture', true); setHidden('ocrReview', false); }, 2000);
}

function playScan(done, ms){
  const scan = $('ocrScanline'), btn = $('ocrBtn'), hint = $('ocrHint');
  scan.classList.add('run');
  btn.disabled = true; btn.textContent = 'กำลังสแกน...';
  hint.textContent = 'AI กำลังอ่านข้อมูลจากสมุดวัคซีน...';
  setTimeout(()=>{ scan.classList.remove('run'); done(); }, ms);
}

async function onOcrFile(input){
  const file = input.files && input.files[0];
  input.value = ''; // reset เผื่อเลือกไฟล์เดิมซ้ำ
  if(!file) return;
  if(!STATE.currentPet){ toast('ไม่พบสัตว์เลี้ยง'); return; }
  playScan(async ()=>{
    try{
      const r = await API.vaccines.scan(STATE.currentPet.id, file);
      STATE.pendingVaccines = r.extracted || [];
      const first = STATE.pendingVaccines[0];
      if(!first){ toast('AI ไม่พบข้อมูลวัคซีนในภาพ'); resetOCR(); return; }
      $('ocrVaccineName').value = first.vaccine_name || '';
      $('ocrDoseDate').value = first.dose_date || '';
      $('ocrNextDue').value = first.next_due_date || '';
      $('ocrVetName').value = first.vet_name || '';
      setHidden('ocrCapture', true);
      setHidden('ocrReview', false);
      const extra = STATE.pendingVaccines.length>1 ? (' (+' + (STATE.pendingVaccines.length-1) + ' รายการรอในคิว)') : '';
      toast('AI สกัดข้อมูลแล้ว โปรดตรวจสอบ' + extra);
    }catch(e){
      toast('สแกนไม่สำเร็จ: ' + e.message);
      resetOCR();
    }
  }, 1200);
}

function cancelOCR(){ resetOCR(); }

async function confirmOCR(){
  if(STATE.mode==='live' && STATE.pendingVaccines[0]){
    const rec = STATE.pendingVaccines[0];
    const btnPatch = {
      vaccine_name: val('ocrVaccineName'),
      dose_date: val('ocrDoseDate') || null,
      next_due_date: val('ocrNextDue') || null,
      vet_name: val('ocrVetName') || null,
    };
    try{
      await API.vaccines.confirm(rec.id, btnPatch);
      STATE.pendingVaccines.shift();
      toast('บันทึกวัคซีนเรียบร้อย ✓');
      resetOCR();
      loadVaccines();
      return;
    }catch(e){
      toast('บันทึกไม่สำเร็จ: ' + e.message);
      return;
    }
  }
  // demo
  resetOCR();
  toast('บันทึกวัคซีนเรียบร้อย ✓ (DEMO)');
}

function resetOCR(){
  const cap = $('ocrCapture'), rev = $('ocrReview'), btn = $('ocrBtn'), hint = $('ocrHint');
  if(!cap) return;
  cap.hidden = false; rev.hidden = true; btn.disabled = false;
  btn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z"/><circle cx="12" cy="13" r="4"/></svg> สแกนสมุดวัคซีน';
  hint.textContent = 'ถ่ายรูปสมุดวัคซีนเพื่อให้ AI สกัดข้อมูลอัตโนมัติ';
}

async function loadVaccines(){
  if(STATE.mode!=='live' || !STATE.currentPet) return;
  const tl = $('vaxTimeline'); if(!tl) return;
  try{
    const r = await API.vaccines.list(STATE.currentPet.id, false);
    const list = r.vaccines || [];
    if(!list.length){ tl.innerHTML = '<div class="wire-empty">ยังไม่มีประวัติวัคซีน — สแกนสมุดวัคซีนเพื่อเริ่ม</div>'; return; }
    const today = new Date();
    tl.innerHTML = list.map(v=>{
      let cls='ok', pill='ครบถ้วน', pillCls='ok';
      if(v.next_due_date){
        const due = new Date(v.next_due_date);
        const days = Math.round((due-today)/86400000);
        if(days < 0){ cls='over'; pill='เลยกำหนด'; pillCls='over'; }
        else if(days <= 30){ cls='warn'; pill='ใกล้ครบ '+days+' วัน'; pillCls='warn'; }
      }
      const mark = cls==='over'
        ? '<path d="M18 6L6 18M6 6l12 12"/>'
        : (cls==='warn' ? '<circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/>' : '<path d="M20 6L9 17l-5-5"/>');
      const sub = [v.dose_date?('ฉีด '+v.dose_date):null, v.next_due_date?('ครบกำหนด '+v.next_due_date):null].filter(Boolean).join(' · ');
      return '<div class="tl-item"><div class="tl-marker '+cls+'">'
        + '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round">'+mark+'</svg></div>'
        + '<div class="tl-body"><div class="tl-top"><strong>'+esc(v.vaccine_name)+'</strong>'
        + '<span class="status-pill '+pillCls+'">'+pill+'</span></div><small>'+esc(sub||'—')+'</small></div></div>';
    }).join('');
  }catch(e){
    toast('โหลดวัคซีนไม่สำเร็จ: ' + e.message);
  }
}
function esc(s){ return String(s==null?'':s).replace(/[&<>"]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }

/* ============================================================
   SOS BLOOD REQUEST FLOW
   ============================================================ */
let sosPetType = 'dog';

function sosGoto(step){
  document.querySelectorAll('.sos-step').forEach(s=>{
    s.classList.toggle('active', s.dataset.sos===step);
  });
  $('sosConfigFooter').style.display = (step==='config') ? 'block' : 'none';
  if(step==='config') fillBlood($('sosBlood'), sosPetType);
}
function sosType(btn, type){
  pickOne(btn);
  sosPetType = type;
  fillBlood($('sosBlood'), type);
}

async function useMyLocation(){
  const loc = await ensureLocation(true);
  updateLocHint();
  toast(loc.fallback ? 'ใช้พิกัดกรุงเทพฯ (โดยประมาณ)' : 'อัปเดตเป็นตำแหน่งปัจจุบันแล้ว');
}

async function ensureLocation(force){
  if(STATE.location && !force) return STATE.location;
  const l = await API.getLocation();
  STATE.location = l;
  return l;
}
function updateLocHint(){
  const l = STATE.location; if(!l) return;
  setText('sosLocHint', l.fallback
    ? 'พิกัดโดยประมาณ (กรุงเทพฯ) · แตะ “ใช้ตำแหน่งฉัน”'
    : 'ใช้ตำแหน่งปัจจุบันของคุณ (' + l.lat.toFixed(4) + ', ' + l.lng.toFixed(4) + ')');
}

function animateNotify(target){
  const cntEl = $('notifyCount'); let c=0;
  const step = ()=>{ c += Math.ceil((target)/8); if(c>=target){ c=target; } cntEl.textContent=c; if(c<target) setTimeout(step,180); };
  cntEl.textContent='0'; step();
}

async function sosSearch(){
  const bloodDisplay = val('sosBlood');
  const typeLabel = sosPetType==='dog' ? 'สุนัข' : 'แมว';
  setText('searchBloodLabel', typeLabel+' · '+bloodDisplay);
  setText('resultBlood', bloodDisplay);
  sosGoto('searching');

  if(STATE.mode!=='live'){
    animateNotify(12);
    setTimeout(()=>sosGoto('results'), 3200);
    return;
  }

  animateNotify(8);
  try{
    const loc = await ensureLocation();
    const clinicName = val('sosClinicName') || null;
    const r = await API.sos.create({
      species: sosPetType,
      blood_type_needed: API.normBlood(bloodDisplay),
      clinic_lat: loc.lat, clinic_lng: loc.lng, clinic_name: clinicName,
    });
    STATE.sosRequestId = r.request_id;
    pollSos(0);
  }catch(e){
    toast('เปิดคำขอไม่สำเร็จ: ' + e.message);
    sosGoto('config');
  }
}

function pollSos(n){
  clearTimeout(STATE.sosPollTimer);
  if(!STATE.sosRequestId) return;
  API.sos.get(STATE.sosRequestId).then(r=>{
    const matches = (r && r.matches) || [];
    if(matches.length){
      renderSosResults(matches);
      sosGoto('results');
      return;
    }
    if(n >= 10){
      renderSosResults([]);   // จับคู่ไม่ได้ในเวลาที่กำหนด
      sosGoto('results');
      return;
    }
    STATE.sosPollTimer = setTimeout(()=>pollSos(n+1), 1200);
  }).catch(e=>{
    toast('ตรวจสอบสถานะไม่สำเร็จ: ' + e.message);
    sosGoto('config');
  });
}

function renderSosResults(matches){
  const list = $('sosResultsList'); if(!list) return;
  setText('resultCount', 'พบ ' + matches.length + ' ราย');
  if(!matches.length){
    list.innerHTML = '<div class="wire-empty">ยังไม่พบผู้บริจาคที่ตรงเงื่อนไขในรัศมีขณะนี้<br>ระบบจะแจ้งเตือนเมื่อมีผู้ตอบรับ</div>';
    return;
  }
  list.innerHTML = matches.map(m=>{
    const name = m.donor_pet_name || 'ผู้บริจาค';
    const owner = m.donor_name ? (' · ' + m.donor_name) : '';
    const dist = (m.distance_km!=null ? m.distance_km : '?') + ' กม.';
    const responded = m.response==='accepted' ? '<span class="dr-badge">✓ ตอบรับแล้ว</span>' : '';
    return '<div class="donor-result online"><div class="dr-avatar">'+speciesEmoji(sosPetType)+'<span class="dr-status"></span></div>'
      + '<div class="dr-info"><div class="dr-top"><strong>'+esc(name)+'</strong>'+responded+'</div>'
      + '<small>'+esc(owner.replace(/^ · /,''))+'</small>'
      + '<div class="dr-dist"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 12-9 12s-9-5-9-12a9 9 0 1118 0z"/><circle cx="12" cy="10" r="3"/></svg> '+esc(dist)+'</div></div>'
      + '<button class="btn-call" onclick="toast(\'กำลังส่งคำขอถึง '+esc(name)+'...\')"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M20 15.5a1 1 0 00-1-1c-1.2 0-2.4-.2-3.5-.6a1 1 0 00-1 .2l-1.5 1.5a15 15 0 01-6.6-6.6l1.5-1.5a1 1 0 00.2-1C7.7 5.9 7.5 4.7 7.5 3.5a1 1 0 00-1-1H4a1 1 0 00-1 1A17 17 0 0020 21a1 1 0 001-1z"/></svg></button></div>';
  }).join('');
}

/* ============================================================
   SOS ALERT (donor received) — เดโมฝั่งผู้บริจาค
   ============================================================ */
function acceptDonation(){
  toast('ขอบคุณ! กำลังนำทางไป รพ.เพ็ทแคร์ 🚗');
  setTimeout(()=>go('map'), 1400);
}

/* ============================================================
   EMERGENCY CLINIC MAP
   ============================================================ */
let CLINICS = [
  {name:'รพ.สัตว์ เพ็ทแคร์ 24 ชม.', addr:'ถ.ลาดพร้าว เขตจตุจักร', rating:'4.8', dist:'1.2 กม.', open:true,
    tags:['🩸 ธนาคารเลือด','🚑 รถฉุกเฉิน']},
  {name:'คลินิกรักษาสัตว์ กรีนวิลล์', addr:'ถ.รัชดาภิเษก เขตดินแดง', rating:'4.6', dist:'3.4 กม.', open:true,
    tags:['🚑 รถฉุกเฉิน','🐾 เฉพาะทาง']},
  {name:'คลินิกหมอน้อย', addr:'ถ.พหลโยธิน เขตบางเขน', rating:'4.5', dist:'5.1 กม.', open:false,
    tags:['🐾 ทั่วไป']},
  {name:'ศูนย์สัตวแพทย์ ซอยอารีย์', addr:'ซอยอารีย์ เขตพญาไท', rating:'4.9', dist:'2.7 กม.', open:true,
    tags:['🩸 ธนาคารเลือด','🚑 รถฉุกเฉิน','🐾 เฉพาะทาง']},
];

async function loadClinics(){
  if(STATE.mode!=='live') return;
  try{
    const loc = await ensureLocation();
    const only24 = $('filter24') && $('filter24').classList.contains('active');
    const r = await API.clinics.nearby(loc.lat, loc.lng, 20, only24);
    const rows = r.clinics || [];
    if(!rows.length){ toast('ไม่พบคลินิกในรัศมี 20 กม.'); return; }
    CLINICS = rows.map(c=>({
      name: c.name,
      addr: c.address || 'ไม่ระบุที่อยู่',
      rating: c.rating!=null ? String(c.rating) : '—',
      dist: (c.distance_km!=null ? c.distance_km : '?') + ' กม.',
      open: !!c.is_24h,
      tags: [ c.is_24h ? '🚑 เปิด 24 ชม.' : '🕐 ตามเวลาทำการ', c.phone ? ('📞 '+c.phone) : null ].filter(Boolean),
    }));
    updatePins();
    selectClinic(0);
    toast('พบคลินิกใกล้คุณ ' + rows.length + ' แห่ง');
  }catch(e){
    toast('โหลดคลินิกไม่สำเร็จ: ' + e.message);
  }
}

function updatePins(){
  const pins = document.querySelectorAll('.map-pin');
  pins.forEach((p, i)=>{
    if(i < CLINICS.length){
      p.style.display = '';
      p.classList.toggle('open', !!CLINICS[i].open);
    }else{
      p.style.display = 'none';
    }
  });
}

function selectClinic(i){
  const c = CLINICS[i]; if(!c) return;
  document.querySelectorAll('.map-pin').forEach((p,idx)=>p.classList.toggle('selected', idx===i));
  setText('cName', c.name);
  $('cAddr').innerHTML = esc(c.addr) + ' · <span class="star">★ '+esc(c.rating)+'</span>';
  setText('cDist', c.dist);
  const openBadge = $('cOpen');
  if(c.open){ openBadge.textContent='เปิด 24 ชม.'; openBadge.classList.remove('closed'); }
  else { openBadge.textContent='ตามเวลาทำการ'; openBadge.classList.add('closed'); }
  const tagsEl = $('cTags');
  tagsEl.innerHTML = c.tags.map(t=>'<span class="c-tag">'+esc(t)+'</span>').join('')
    + '<span class="c-tag">📍 '+esc(c.dist)+'</span>';
}

function toggle24(btn){
  btn.classList.toggle('active');
  const on = btn.classList.contains('active');
  if(STATE.mode==='live'){ loadClinics(); toast(on?'แสดงเฉพาะที่เปิด 24 ชม.':'แสดงทั้งหมด'); return; }
  document.querySelectorAll('.map-pin').forEach(p=>{
    if(!p.classList.contains('open')) p.style.display = on ? 'none' : 'block';
  });
  toast(on ? 'แสดงเฉพาะที่เปิด 24 ชม.' : 'แสดงทั้งหมด');
}

/* ============================================================
   DONOR SETUP
   ============================================================ */
let donorRadius = 10;
function pickRadius(btn, km){
  pickOne(btn);
  donorRadius = km;
  setText('rvLabel', km+' กม.');
  const sizes = {5:90, 10:130, 20:165};
  const ring = $('rvRing');
  ring.style.width = sizes[km]+'px';
  ring.style.height = sizes[km]+'px';
}
function toggleSwitch(el){
  el.classList.toggle('on');
  toast(el.classList.contains('on') ? 'เปิดรับการแจ้งเตือน SOS' : 'ปิดรับการแจ้งเตือน');
}

async function submitDonor(){
  if(STATE.mode==='live'){
    if(!STATE.currentPet){ toast('ไม่พบสัตว์เลี้ยง'); return; }
    // donor รองรับ radius 5/10/15/20 — map 20->20 ปกติ
    const available = $('donorSwitch') && $('donorSwitch').classList.contains('on');
    const btn = $('donorSubmitBtn'); btn.disabled=true; btn.textContent='กำลังบันทึก...';
    try{
      await API.pets.donor(STATE.currentPet.id, {
        is_donor: true, eligible: true, radius_km: donorRadius, available: !!available,
      });
      STATE.currentPet.is_donor = 1;
      renderHome(STATE.currentPet);
      toast('ลงทะเบียนเป็นผู้บริจาคสำเร็จ! 🎉');
    }catch(e){
      toast('ลงทะเบียนไม่สำเร็จ: ' + e.message);
    }finally{
      btn.disabled=false; btn.textContent='ยืนยันเป็นผู้บริจาค';
    }
    return;
  }
  toast('ลงทะเบียนเป็นผู้บริจาคสำเร็จ! 🎉 (DEMO)');
}

/* ============================================================
   NEW FEATURES — shared helpers & mock data
   (ทุกฟีเจอร์ใหม่: live เรียก API จริง, ล้มเหลว/DEMO -> ใช้ mock
    เพื่อให้เปิดไฟล์เดี่ยว ๆ ยังเดโมได้ ตาม pattern เดิม)
   ============================================================ */
let MARKET_CACHE = {}, FEED_CACHE = {};
let AD_PHOTOS = 0, COMPOSE_PHOTOS = 0;
const DIARY_DRAFT = { mood:null, photos:0 };

function todayISO(){ return new Date().toISOString().slice(0,10); }
function nowTime(){ const d=new Date(); return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'); }
const THAI_MONTHS = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
function fmtDate(d){
  if(!d) return '';
  const dt=new Date(d); if(isNaN(dt)) return String(d);
  return dt.getDate()+' '+THAI_MONTHS[dt.getMonth()]+' '+(dt.getFullYear()+543);
}
function fmtPrice(satang){ const b=(Number(satang)||0)/100; return '฿'+b.toLocaleString('th-TH'); }
function activeVal(id){ const a=document.querySelector('#'+id+' .type-chip.active'); return a?a.dataset.val:''; }
function activeValScope(scope){ const a=document.querySelector(scope+' .type-chip.active'); return a?a.dataset.val:''; }
function resetChipRow(id,defVal){ document.querySelectorAll('#'+id+' .type-chip').forEach(c=>c.classList.toggle('active', c.dataset.val===defVal)); }
function markFieldError(id){ const el=$(id); if(!el) return; el.style.borderColor='var(--danger)'; setTimeout(()=>{ el.style.borderColor=''; },1800); }

/* ---- generic upload-grid (mock: ไม่มี R2 endpoint ในโปรโตไทป์ จำลอง thumb) ---- */
function resetUploadGrid(gridId,countId,max,addFn){
  const grid=$(gridId); if(!grid) return;
  grid.innerHTML='<button class="upload-tile" onclick="'+addFn+'()" aria-label="เพิ่มรูป">'
    +'<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z"/><circle cx="12" cy="13" r="4"/></svg>'
    +'<small id="'+countId+'">เพิ่มรูป 0/'+max+'</small></button>';
}
function addMockPhoto(gridId,countId,max,onChange){
  const grid=$(gridId); if(!grid) return;
  const cur=grid.querySelectorAll('.upload-thumb').length;
  if(cur>=max){ toast('เพิ่มรูปได้สูงสุด '+max+' รูป'); return; }
  const thumb=document.createElement('div');
  thumb.className='upload-thumb';
  thumb.innerHTML='🖼️<button class="upload-x" onclick="removeMockPhoto(this,\''+countId+'\','+max+')" aria-label="ลบรูป">×</button>';
  grid.insertBefore(thumb, grid.querySelector('.upload-tile'));
  const n=grid.querySelectorAll('.upload-thumb').length;
  const c=$(countId); if(c) c.textContent='เพิ่มรูป '+n+'/'+max;
  if(onChange) onChange(n);
}
function removeMockPhoto(btn,countId,max){
  const thumb=btn.closest('.upload-thumb'); if(!thumb) return;
  const grid=thumb.parentElement; thumb.remove();
  const n=grid.querySelectorAll('.upload-thumb').length;
  const c=$(countId); if(c) c.textContent='เพิ่มรูป '+n+'/'+max;
  if(countId==='diaryUploadCount'){ DIARY_DRAFT.photos=n; updateDiarySaveBtn(); }
  if(countId==='composeUploadCount'){ COMPOSE_PHOTOS=n; updateComposeBtn(); }
  if(countId==='adUploadCount'){ AD_PHOTOS=n; }
}
function diaryAddPhoto(){ addMockPhoto('diaryUpload','diaryUploadCount',6,(n)=>{ DIARY_DRAFT.photos=n; updateDiarySaveBtn(); }); }
function adAddPhoto(){ addMockPhoto('adUpload','adUploadCount',8,(n)=>{ AD_PHOTOS=n; }); }
function composeAddPhoto(){ addMockPhoto('composeUpload','composeUploadCount',10,(n)=>{ COMPOSE_PHOTOS=n; updateComposeBtn(); }); }

/* ============================================================
   MORE HUB
   ============================================================ */
function renderMore(){
  const nameEl=$('greetName');
  if(nameEl) setText('moreOwnerName', nameEl.textContent || 'ผู้ใช้');
  const n = STATE.pets ? STATE.pets.length : 0;
  setText('moreOwnerSub', (n>0 ? (n+' สัตว์เลี้ยง') : 'ยังไม่มีสัตว์เลี้ยง') + ' · แตะเพื่อจัดการบัญชี');
}

/* ============================================================
   OWNER DIARY
   ============================================================ */
const MOOD = {
  happy:  { emoji:'😄', label:'มีความสุข', pill:'ok'   },
  normal: { emoji:'🙂', label:'ปกติ',      pill:'ok'   },
  sad:    { emoji:'😔', label:'เศร้า',     pill:''     },
  sick:   { emoji:'😣', label:'ป่วย',      pill:'over' },
  worried:{ emoji:'😴', label:'เหนื่อย',   pill:'warn' },
};
let MOCK_DIARY = [
  { id:'d1', pet_id:null, mood:'happy',  entry_date:'2026-08-15', body:'วันนี้พาไปเดินเล่นที่สวนรถไฟ วิ่งเล่นสนุกมาก เจอเพื่อนหมาตัวใหม่ด้วย 🐶', tags:['เที่ยว','เล่น'], time:'17:30', media_count:2 },
  { id:'d2', pet_id:null, mood:'sick',   entry_date:'2026-08-12', body:'ดูซึม ๆ ไม่ค่อยกินอาหาร พาไปหาหมอ คุณหมอบอกแค่ท้องเสียเล็กน้อย ให้ยามากิน', tags:['หาหมอ'], time:'10:05', media_count:1 },
  { id:'d3', pet_id:null, mood:'normal', entry_date:'2026-08-09', body:'อาบน้ำตัดขนเรียบร้อย หอมสะอาดเลย ✨', tags:['อาบน้ำ'], time:'14:20', media_count:0 },
];

async function loadDiary(){
  renderDiaryPetSwitcher();
  const tl=$('diaryTimeline'); if(tl) tl.innerHTML=diarySkeleton();
  if(STATE.mode==='live'){
    try{
      const params={ limit:20 };
      if(STATE.diaryPetFilter) params.pet_id=STATE.diaryPetFilter;
      const r=await API.diary.list(params);
      renderDiaryTimeline(r.items||[]);
      return;
    }catch(e){ /* backend ยังไม่พร้อม -> ใช้ mock */ }
  }
  renderDiaryTimeline(MOCK_DIARY.slice());
}

function renderDiaryPetSwitcher(){
  const el=$('diaryPetSwitcher'); if(!el) return;
  const pets=STATE.pets||[];
  if(!pets.length){ el.innerHTML=''; el.style.display='none'; return; }
  el.style.display='';
  let html='<button class="diary-pet'+(!STATE.diaryPetFilter?' active':'')+'" onclick="diarySelectPet(null)"><span class="avatar-ring"><span class="avatar" style="--g1:#8FBF9F;--g2:#4A7856">🐾</span></span><span>ทั้งหมด</span></button>';
  html+=pets.map(p=>'<button class="diary-pet'+(STATE.diaryPetFilter===p.id?' active':'')+'" onclick="diarySelectPet(\''+p.id+'\')"><span class="avatar-ring"><span class="avatar" style="--g1:#8FBF9F;--g2:#4A7856">'+speciesEmoji(p.species)+'</span></span><span>'+esc(p.name)+'</span></button>').join('');
  el.innerHTML=html;
}
function diarySelectPet(id){ STATE.diaryPetFilter=id; loadDiary(); }

function diarySkeleton(){
  return Array(3).fill('<div class="tl-item"><div class="tl-marker mood"></div><div class="tl-body"><div class="sk" style="height:14px;width:42%;margin-bottom:9px"></div><div class="sk" style="height:38px"></div></div></div>').join('');
}
function diaryPhotoStrip(n){
  if(!n) return '';
  let html='<div class="diary-photos">';
  const show=Math.min(n,3);
  for(let i=0;i<show;i++) html+='<div class="dp-thumb">🖼️</div>';
  if(n>3) html+='<div class="dp-thumb dp-more">+'+(n-3)+'</div>';
  return html+'</div>';
}
function renderDiaryTimeline(items){
  const tl=$('diaryTimeline'); if(!tl) return;
  const sum=$('diarySummary');
  if(!items.length){
    if(sum) sum.hidden=true;
    tl.innerHTML='<div class="wire-empty"><span class="empty-ic">📔</span>ยังไม่มีบันทึก<br>เริ่มบันทึกความทรงจำแรกของเพื่อนตัวน้อย<button class="btn-primary" onclick="openDiaryWrite()">เขียนบันทึกแรก</button></div>';
    return;
  }
  if(sum){ sum.hidden=false; sum.innerHTML='<span class="result-count">'+items.length+' บันทึก</span> · เรียงล่าสุด'; }
  tl.innerHTML=items.map(e=>{
    const m=MOOD[e.mood]||{emoji:'📝',label:'',pill:''};
    const excerpt=e.body_excerpt||e.body||'';
    const tags=(e.tags||[]).map(t=>'#'+esc(t)).join(' ');
    const pill=m.label?('<span class="status-pill '+(m.pill||'ok')+'">'+esc(m.label)+'</span>'):'';
    return '<div class="tl-item"><div class="tl-marker mood '+esc(e.mood||'')+'">'+m.emoji+'</div>'
      +'<div class="tl-body"><div class="tl-top"><strong>'+esc(fmtDate(e.entry_date))+'</strong>'+pill+'</div>'
      +'<div class="diary-body-text">'+esc(excerpt)+'</div>'
      +diaryPhotoStrip(e.media_count||0)
      +'<div class="diary-meta">'+(e.time?('<span>🕑 '+esc(e.time)+'</span>'):'')+(tags?('<span class="dm-tag">'+tags+'</span>'):'')+'</div>'
      +'</div></div>';
  }).join('');
}

function openDiaryWrite(){
  DIARY_DRAFT.mood=null; DIARY_DRAFT.photos=0;
  document.querySelectorAll('#diaryMoodPicker .mood-chip').forEach(c=>{ c.classList.remove('active'); c.setAttribute('aria-pressed','false'); });
  document.querySelectorAll('#diaryTags .type-chip').forEach(c=>c.classList.remove('active'));
  const body=$('diaryBody'); if(body) body.value='';
  const date=$('diaryDate'); if(date) date.value=todayISO();
  resetUploadGrid('diaryUpload','diaryUploadCount',6,'diaryAddPhoto');
  updateDiarySaveBtn();
  go('diary-write');
}
function diaryPickMood(btn,mood){
  const on=btn.classList.contains('active');
  document.querySelectorAll('#diaryMoodPicker .mood-chip').forEach(c=>{ c.classList.remove('active'); c.setAttribute('aria-pressed','false'); });
  if(!on){ btn.classList.add('active'); btn.setAttribute('aria-pressed','true'); DIARY_DRAFT.mood=mood; }
  else DIARY_DRAFT.mood=null;
  updateDiarySaveBtn();
}
function diaryToggleTag(btn){ btn.classList.toggle('active'); }
function updateDiarySaveBtn(){
  const has = DIARY_DRAFT.mood || val('diaryBody');
  const btn=$('diarySaveBtn'); if(btn) btn.disabled=!has;
}
async function saveDiary(){
  const body=val('diaryBody');
  const mood=DIARY_DRAFT.mood;
  if(!mood && !body){ toast('ใส่อารมณ์หรือเรื่องราวอย่างน้อย 1 อย่าง'); return; }
  const tags=[...document.querySelectorAll('#diaryTags .type-chip.active')].map(c=>c.textContent.trim());
  const entry_date=val('diaryDate')||todayISO();
  const btn=$('diarySaveBtn'); if(btn){ btn.disabled=true; btn.textContent='กำลังบันทึก...'; }
  if(STATE.mode==='live'){
    try{
      await API.diary.create({ body:body||'', mood:mood||null, tags, entry_date });
      // อัปโหลดรูปจริงเป็นเฟสถัดไป (POST /diary/:id/media)
      toast('บันทึกไดอารี่แล้ว ✓');
      if(btn){ btn.disabled=false; btn.textContent='บันทึก'; }
      go('diary'); return;
    }catch(e){ /* fall back to mock */ }
  }
  MOCK_DIARY.unshift({ id:'d'+Date.now(), pet_id:STATE.diaryPetFilter||null, mood:mood||'normal', entry_date, body:body||'', tags, time:nowTime(), media_count:DIARY_DRAFT.photos||0 });
  if(btn){ btn.disabled=false; btn.textContent='บันทึก'; }
  toast('บันทึกไดอารี่แล้ว ✓');
  go('diary');
}

/* ============================================================
   MARKETPLACE / ADS
   ============================================================ */
const AD_CATS = [
  { slug:'all', name:'ทั้งหมด' }, { slug:'food', name:'อาหาร' }, { slug:'toys', name:'ของเล่น' },
  { slug:'equipment', name:'อุปกรณ์' }, { slug:'grooming', name:'กรูมมิ่ง' }, { slug:'health', name:'สุขภาพ' }, { slug:'other', name:'อื่น ๆ' },
];
let MOCK_ADS = [
  { id:'ad1', title:'อาหารเม็ดสุนัขพรีเมียม 3 กก. รสไก่', price:59000, emoji:'🦴', cat:'food', badge:'new', dist:'1.2 กม.', rating:'4.8', condition:'new', species:'dog', province:'กรุงเทพฯ', seller:'PetShop สาขาลาดพร้าว', verified:true, desc:'อาหารสุนัขเกรดพรีเมียม โปรตีนสูง เหมาะกับสุนัขโตทุกสายพันธุ์ สินค้าใหม่ยังไม่แกะซีล' },
  { id:'ad2', title:'ไม้ตกแมวขนนกธรรมชาติ', price:12000, emoji:'🧸', cat:'toys', badge:'', dist:'2.4 กม.', rating:'4.6', condition:'new', species:'cat', province:'กรุงเทพฯ', seller:'ร้านทาสแมว', verified:false, desc:'ไม้ตกแมวขนนกธรรมชาติ กระตุ้นสัญชาตญาณการล่า น้องแมวชอบมาก' },
  { id:'ad3', title:'กรงสุนัขพับได้ ขนาดกลาง (มือสอง)', price:45000, emoji:'🏠', cat:'equipment', badge:'sale', dist:'5.1 กม.', rating:'4.5', condition:'used', species:'dog', province:'นนทบุรี', seller:'คุณแม็ก', verified:false, desc:'กรงเหล็กพับได้ ใช้งาน 3 เดือน สภาพดี ไม่มีสนิม พร้อมถาดรอง' },
  { id:'ad4', title:'ปลอกคอแมวพร้อมกระดิ่ง', price:8000, emoji:'🐈', cat:'equipment', badge:'new', dist:'0.8 กม.', rating:'4.9', condition:'new', species:'cat', province:'กรุงเทพฯ', seller:'MeowMeow Shop', verified:true, desc:'ปลอกคอนุ่ม ปรับขนาดได้ พร้อมกระดิ่งน่ารัก มีระบบปลดล็อกนิรภัย' },
  { id:'ad5', title:'แชมพูอาบน้ำสุนัข สูตรอ่อนโยน 500ml', price:22000, emoji:'🧴', cat:'grooming', badge:'', dist:'3.0 กม.', rating:'4.7', condition:'new', species:'both', province:'กรุงเทพฯ', seller:'Groom & Care', verified:true, desc:'แชมพูสูตรอ่อนโยน ลดกลิ่นตัว เหมาะกับผิวแพ้ง่าย กลิ่นหอมติดทน' },
  { id:'ad6', title:'วิตามินบำรุงขน สุนัข-แมว', price:35000, emoji:'💊', cat:'health', badge:'sale', dist:'6.7 กม.', rating:'4.4', condition:'new', species:'both', province:'ปทุมธานี', seller:'VetCare Pharmacy', verified:true, desc:'อาหารเสริมบำรุงขนและผิวหนัง ผสมโอเมก้า 3-6 บำรุงจากภายใน' },
];

function fillAdCategories(){
  const sel=$('adCategory'); if(!sel) return;
  sel.innerHTML=AD_CATS.filter(c=>c.slug!=='all').map(c=>'<option value="'+c.slug+'">'+esc(c.name)+'</option>').join('');
}
function renderMarketCategories(){
  const el=$('marketCategories'); if(!el) return;
  const cur=STATE.marketCat||'all';
  el.innerHTML=AD_CATS.map(c=>'<button class="filter-chip'+(c.slug===cur?' active':'')+'" aria-selected="'+(c.slug===cur)+'" onclick="marketFilterCat(\''+c.slug+'\')">'+esc(c.name)+'</button>').join('');
}
function marketFilterCat(slug){ STATE.marketCat=slug; loadMarket(); }
function marketSearch(){ STATE.marketQuery=(val('marketSearch')||'').toLowerCase(); loadMarket(); }
function marketClearFilter(){ STATE.marketCat='all'; STATE.marketQuery=''; const s=$('marketSearch'); if(s) s.value=''; loadMarket(); }

function marketSkeleton(){
  return Array(6).fill('<div class="market-card"><div class="market-thumb sk"></div><div class="market-info"><div class="sk" style="height:13px;margin-bottom:9px"></div><div class="sk" style="height:16px;width:55%"></div></div></div>').join('');
}
function mapApiAd(it){
  return { id:it.id, title:it.title, price:it.price, emoji:'📦', cat:'', badge:(it.condition==='new'?'new':''), dist:(it.province||''), rating:'—', condition:it.condition, species:'both', province:it.province, seller:(it.seller&&it.seller.display_name)||'ผู้ขาย', verified:false, desc:'' };
}
async function loadMarket(){
  renderMarketCategories();
  const grid=$('marketGrid'); if(grid) grid.innerHTML=marketSkeleton();
  const sel=$('adCategory'); if(sel && !sel.options.length) fillAdCategories();
  if(STATE.mode==='live'){
    try{
      const params={ limit:20 };
      if(STATE.marketCat && STATE.marketCat!=='all') params.category=STATE.marketCat;
      if(STATE.marketQuery) params.q=STATE.marketQuery;
      const r=await API.ads.list(params);
      renderMarketGrid((r.items||[]).map(mapApiAd));
      return;
    }catch(e){ /* backend ยังไม่พร้อม -> ใช้ mock */ }
  }
  const q=STATE.marketQuery, cat=STATE.marketCat||'all';
  const items=MOCK_ADS.filter(a=>(cat==='all'||a.cat===cat) && (!q||a.title.toLowerCase().indexOf(q)!==-1));
  renderMarketGrid(items);
}
function renderMarketGrid(items){
  const grid=$('marketGrid'); if(!grid) return;
  const sum=$('marketSummary');
  if(!items.length){
    if(sum) sum.hidden=true;
    grid.innerHTML='<div class="wire-empty" style="grid-column:1/-1"><span class="empty-ic">🔍</span>ไม่พบสินค้าที่ตรงกับตัวกรอง<button class="btn-outline" onclick="marketClearFilter()">ล้างตัวกรอง</button></div>';
    return;
  }
  if(sum){ sum.hidden=false; sum.innerHTML='<span class="result-count">พบ '+items.length+' รายการ</span>'; }
  MARKET_CACHE={}; items.forEach(a=>{ MARKET_CACHE[a.id]=a; });
  grid.innerHTML=items.map(a=>{
    const badge=a.badge==='new'?'<span class="m-badge new">ใหม่</span>':(a.badge==='sale'?'<span class="m-badge sale">ลดราคา</span>':'');
    return '<button class="market-card" onclick="openMarketDetail(\''+a.id+'\')" aria-label="'+esc(a.title)+' ราคา '+fmtPrice(a.price)+'">'
      +'<div class="market-thumb">'+esc(a.emoji||'📦')+badge+'</div>'
      +'<div class="market-info"><div class="market-title">'+esc(a.title)+'</div>'
      +'<span class="price">'+fmtPrice(a.price)+'</span>'
      +'<div class="market-meta"><span>📍 '+esc(a.dist||a.province||'—')+'</span><span class="star">★ '+esc(a.rating||'—')+'</span></div>'
      +'</div></button>';
  }).join('');
}
async function openMarketDetail(id){
  STATE.marketCurrent=id;
  go('market-detail');
  const body=$('marketDetailBody');
  let ad=MARKET_CACHE[id];
  if(STATE.mode==='live'){
    if(body) body.innerHTML='<div class="market-gallery sk"></div>';
    try{
      const r=await API.ads.get(id);
      if(r && r.ad){
        ad={ id:r.ad.id, title:r.ad.title, price:r.ad.price, emoji:'📦', cat:'', badge:'', dist:r.ad.province||'', rating:'—', condition:r.ad.condition, species:r.ad.species_tag||'both', province:r.ad.province, seller:(r.seller&&r.seller.display_name)||'ผู้ขาย', verified:false, desc:r.ad.description||'' };
      }
    }catch(e){ /* fall back to cache */ }
  }
  renderMarketDetail(ad);
}
function renderMarketDetail(ad){
  const body=$('marketDetailBody'); if(!body) return;
  if(!ad){ body.innerHTML='<div class="wire-empty">ไม่พบสินค้านี้</div>'; return; }
  const condLabel=ad.condition==='new'?'ใหม่':'มือสอง';
  const specLabel=ad.species==='dog'?'สุนัข':(ad.species==='cat'?'แมว':'สุนัข/แมว');
  body.innerHTML=
    '<div class="market-gallery">'+esc(ad.emoji||'📦')+'<div class="gal-dots"><i class="on"></i><i></i><i></i></div></div>'
   +'<div class="md-title">'+esc(ad.title)+'</div>'
   +'<div class="md-price">'+fmtPrice(ad.price)+'</div>'
   +'<div class="md-pills"><span class="status-pill ok">'+esc(condLabel)+'</span><span class="status-pill ok">เหมาะกับ '+esc(specLabel)+'</span></div>'
   +'<div class="seller-card"><div class="mini-emoji">🏪</div><div><strong>'+esc(ad.seller||'ผู้ขาย')+'</strong><small>⭐ '+esc(ad.rating||'—')+' · '+esc(ad.province||'')+'</small></div>'
     +(ad.verified?'<span class="dr-badge">✓ ยืนยันแล้ว</span>':'')+'<button class="mini-link" onclick="toast(\'ดูร้าน (จำลอง)\')">ดูร้าน</button></div>'
   +'<h3 class="section-title">รายละเอียดสินค้า</h3>'
   +'<p class="md-desc">'+esc(ad.desc||'ไม่มีรายละเอียดเพิ่มเติม')+'</p>'
   +'<div class="loc-card" style="margin-top:14px"><span class="loc-ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 12-9 12s-9-5-9-12a9 9 0 1118 0z"/><circle cx="12" cy="10" r="3"/></svg></span><div><strong>'+esc(ad.province||'—')+'</strong><small>ห่าง '+esc(ad.dist||'—')+'</small></div><button class="mini-link" onclick="go(\'map\')">ดูแผนที่</button></div>';
}
function contactSeller(){ toast('กำลังโทรหาผู้ขาย… (จำลอง)'); }
function reportAd(){
  if(STATE.mode==='live' && STATE.marketCurrent){
    API.ads.report(STATE.marketCurrent, { reason:'other' }).then(()=>toast('รายงานประกาศแล้ว ขอบคุณ')).catch(()=>toast('รายงานประกาศแล้ว (จำลอง)'));
    return;
  }
  toast('รายงานประกาศแล้ว (จำลอง)');
}
function openMarketPost(){
  fillAdCategories();
  const t=$('adTitle'); if(t) t.value='';
  const p=$('adPrice'); if(p) p.value='';
  const d=$('adDesc'); if(d) d.value='';
  const neg=$('adNegotiable'); if(neg) neg.checked=false;
  resetChipRow('adCondition','new');
  resetChipRow('adSpecies','both');
  resetUploadGrid('adUpload','adUploadCount',8,'adAddPhoto');
  AD_PHOTOS=0;
  go('market-post');
}
async function publishAd(){
  const title=val('adTitle');
  const priceBaht=parseFloat(val('adPrice'));
  if(!title){ markFieldError('adTitle'); toast('กรอกชื่อสินค้า'); return; }
  if(!Number.isFinite(priceBaht) || priceBaht<0){ markFieldError('adPrice'); toast('กรอกราคาให้ถูกต้อง'); return; }
  const cat=val('adCategory');
  const condition=activeVal('adCondition')||'new';
  const species=activeVal('adSpecies')||'both';
  const priceSatang=Math.round(priceBaht*100);
  const btn=$('adPublishBtn'); if(btn){ btn.disabled=true; btn.textContent='กำลังเผยแพร่…'; }
  if(STATE.mode==='live'){
    try{
      await API.ads.create({ category_id:cat, title, description:val('adDesc')||null, price:priceSatang, condition, species_tag:species, province:'กรุงเทพฯ' });
      // อัปโหลดรูปจริงเป็นเฟสถัดไป (POST /ads/:id/images)
      toast('เผยแพร่ประกาศแล้ว ✓');
      if(btn){ btn.disabled=false; btn.textContent='เผยแพร่ประกาศ'; }
      marketClearFilter(); go('market'); return;
    }catch(e){ /* fall back to mock */ }
  }
  MOCK_ADS.unshift({ id:'ad'+Date.now(), title, price:priceSatang, emoji:'📦', cat, badge:(condition==='new'?'new':''), dist:'ใกล้คุณ', rating:'ใหม่', condition, species, province:'กรุงเทพฯ', seller:'คุณ (ประกาศของฉัน)', verified:false, desc:val('adDesc') });
  if(btn){ btn.disabled=false; btn.textContent='เผยแพร่ประกาศ'; }
  STATE.marketCat='all'; STATE.marketQuery=''; const s=$('marketSearch'); if(s) s.value='';
  toast('เผยแพร่ประกาศแล้ว ✓');
  go('market');
}

/* ============================================================
   SOCIAL FEED
   ============================================================ */
let MOCK_FEED = [
  { id:'p1', pet:'มะขาม', owner:'กนกวรรณ', emoji:'🐕', time:'2 ชม.', body:'วันนี้พามะขามไปว่ายน้ำครั้งแรก ตื่นเต้นมากกก 🏊 ตอนแรกกลัว แต่พอชินแล้วสนุกใหญ่เลย', media:1, mediaEmoji:'🐕', likes:24, comments:2, shares:2, liked:false },
  { id:'p2', pet:'ข้าวปุ้น', owner:'ต้นน้ำ', emoji:'🐈', time:'5 ชม.', body:'เจ้าเหมียวนอนทั้งวัน ขี้เกียจสุด ๆ 😹', media:2, mediaEmoji:'🐈', likes:58, comments:1, shares:1, liked:true },
  { id:'p3', pet:'บ๊อบบี้', owner:'แพรว', emoji:'🐕', time:'1 วัน', body:'ขอบคุณชุมชนนี้มากที่ช่วยตามหาผู้บริจาคเลือดให้บ๊อบบี้ตอนผ่าตัด ตอนนี้แข็งแรงดีแล้ว ❤️🩸', media:0, mediaEmoji:'🐕', likes:132, comments:1, shares:9, liked:false },
];
const MOCK_COMMENTS = {
  p1:[ {name:'ต้นน้ำ',emoji:'🐈',body:'น่ารักมากก 😍',time:'1 ชม.'}, {name:'แพรว',emoji:'🐕',body:'มะขามเก่งมาก!',time:'30 นาที'} ],
  p2:[ {name:'กนกวรรณ',emoji:'🐕',body:'ขี้เกียจแบบน่ารัก 😹',time:'2 ชม.'} ],
  p3:[ {name:'กนกวรรณ',emoji:'🐕',body:'ดีใจด้วยนะคะ 🎉',time:'20 ชม.'} ],
};
const MOCK_STORIES = [
  { name:'ข้าวปุ้น', emoji:'🐈', viewed:false, items:[ {emoji:'🐈',caption:'อรุณสวัสดิ์ 🌞',time:'3 ชม.'}, {emoji:'🐟',caption:'ได้กินปลาแล้ว!',time:'2 ชม.'} ] },
  { name:'บ๊อบบี้', emoji:'🐕', viewed:false, items:[ {emoji:'🎾',caption:'เล่นบอลกันน~',time:'5 ชม.'} ] },
  { name:'มิลค์', emoji:'🐈', viewed:true, items:[ {emoji:'😴',caption:'ง่วง…',time:'8 ชม.'} ] },
];

async function loadFeed(){
  renderStoryStrip();
  const list=$('feedList'); if(list) list.innerHTML=feedSkeleton();
  if(STATE.mode==='live'){
    try{
      const r=await API.social.feed({ limit:20 });
      renderFeed((r.items||[]).map(mapApiPost));
      return;
    }catch(e){ /* backend ยังไม่พร้อม -> ใช้ mock */ }
  }
  renderFeed(MOCK_FEED);
}
function mapApiPost(it){
  return { id:it.id, pet:'', owner:(it.author&&it.author.display_name)||'ผู้ใช้', emoji:'🐾', time:fmtDate(it.created_at), body:it.body||'', media:(it.media&&it.media.length)||0, mediaEmoji:'🐾', likes:it.like_count||0, comments:it.comment_count||0, shares:it.share_count||0, liked:!!it.liked_by_me };
}
function feedSkeleton(){
  return Array(2).fill('<div class="feed-post"><div class="post-head"><div class="sk" style="width:42px;height:42px;border-radius:50%"></div><div style="flex:1"><div class="sk" style="height:13px;width:40%;margin-bottom:7px"></div><div class="sk" style="height:10px;width:25%"></div></div></div><div class="sk" style="height:14px;margin:0 14px 8px"></div><div class="sk" style="height:180px;border-radius:0"></div></div>').join('');
}
function renderFeed(items){
  const list=$('feedList'); if(!list) return;
  if(!items.length){
    list.innerHTML='<div class="wire-empty"><span class="empty-ic">🐾</span>ยังไม่มีโพสต์ในชุมชน — เริ่มแชร์เรื่องราวแรก<button class="btn-primary" onclick="openCompose()">สร้างโพสต์</button></div>';
    return;
  }
  FEED_CACHE={}; items.forEach(p=>{ FEED_CACHE[p.id]=p; });
  list.innerHTML=items.map(feedPostHTML).join('');
}
function feedPostHTML(p){
  const media = p.media>1
    ? '<div class="post-media grid2">'+Array(Math.min(p.media,4)).fill('<span>'+esc(p.mediaEmoji||'🐾')+'</span>').join('')+'</div>'
    : (p.media===1 ? '<div class="post-media">'+esc(p.mediaEmoji||'🐾')+'</div>' : '');
  const title = p.pet ? ('<strong>'+esc(p.pet)+'</strong>') : ('<strong>'+esc(p.owner)+'</strong>');
  const subOwner = p.pet ? (esc(p.owner)+' · ') : '';
  return '<article class="feed-post" id="post-'+esc(p.id)+'">'
    +'<div class="post-head"><span class="avatar-ring"><span class="avatar" style="--g1:#8FBF9F;--g2:#4A7856">'+esc(p.emoji||'🐾')+'</span></span>'
    +'<div class="post-head-info">'+title+'<small>'+subOwner+esc(p.time)+'</small></div>'
    +'<button class="post-menu" onclick="toast(\'ตัวเลือกโพสต์ — เร็ว ๆ นี้\')" aria-label="ตัวเลือกโพสต์">•••</button></div>'
    +(p.body?'<div class="post-text">'+esc(p.body)+'</div>':'')
    +media
    +'<div class="post-stats"><span>❤️ '+p.likes+'</span><span>💬 '+p.comments+'</span><span>↗ '+p.shares+'</span></div>'
    +'<div class="post-actions">'
      +'<button class="post-btn'+(p.liked?' liked':'')+'" onclick="toggleLike(this,\''+p.id+'\')" aria-label="ถูกใจ" aria-pressed="'+(p.liked?'true':'false')+'"><svg viewBox="0 0 24 24" width="19" height="19" fill="'+(p.liked?'currentColor':'none')+'" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-4.5-7-10a4 4 0 017-2.6A4 4 0 0119 11c0 5.5-7 10-7 10z"/></svg> ถูกใจ</button>'
      +'<button class="post-btn" onclick="openComments(\''+p.id+'\')" aria-label="คอมเมนต์"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 01-9 8 9 9 0 01-4-.9L3 20l1.4-4.1A8.4 8.4 0 0112 3.5a8.4 8.4 0 019 8z"/></svg> คอมเมนต์</button>'
      +'<button class="post-btn" onclick="sharePost(\''+p.id+'\')" aria-label="แชร์"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12v8a2 2 0 002 2h12a2 2 0 002-2v-8"/><path d="M16 6l-4-4-4 4M12 2v13"/></svg> แชร์</button>'
    +'</div></article>';
}
function toggleLike(btn,id){
  const p=FEED_CACHE[id]; if(!p) return;
  p.liked=!p.liked;
  p.likes += p.liked?1:-1;
  btn.classList.toggle('liked',p.liked);
  btn.setAttribute('aria-pressed', p.liked?'true':'false');
  const svg=btn.querySelector('svg'); if(svg) svg.setAttribute('fill', p.liked?'currentColor':'none');
  const post=$('post-'+id);
  if(post){ const spans=post.querySelectorAll('.post-stats span'); if(spans[0]) spans[0].textContent='❤️ '+p.likes; }
  if(STATE.mode==='live'){ (p.liked?API.social.like(id):API.social.unlike(id)).catch(()=>{}); }
}
function sharePost(id){
  const p=FEED_CACHE[id];
  if(p){ p.shares++; const post=$('post-'+id); if(post){ const spans=post.querySelectorAll('.post-stats span'); if(spans[2]) spans[2].textContent='↗ '+p.shares; } }
  if(STATE.mode==='live') API.social.share(id).catch(()=>{});
  toast('แชร์โพสต์แล้ว ✓');
}

/* comment sheet */
function openComments(id){
  STATE.commentPost=id;
  const local=MOCK_COMMENTS[id]||[];
  renderComments(local);
  if(STATE.mode==='live'){
    API.social.comments(id,{ limit:30 })
      .then(r=>renderComments((r.items||[]).map(c=>({ name:(c.author&&c.author.display_name)||'ผู้ใช้', emoji:'🐾', body:c.body, time:fmtDate(c.created_at) }))))
      .catch(()=>{});
  }
  const b=$('commentBackdrop'), s=$('commentSheet');
  if(b) b.classList.add('show');
  if(s) s.classList.add('show');
}
function renderComments(comments){
  const list=$('commentList'); if(!list) return;
  setText('commentTitle','ความคิดเห็น ('+comments.length+')');
  if(!comments.length){ list.innerHTML='<div class="wire-empty">ยังไม่มีความคิดเห็น — เป็นคนแรกที่แสดงความคิดเห็น</div>'; return; }
  list.innerHTML=comments.map(c=>'<div class="comment-row"><div class="avatar" style="--g1:#8FBF9F;--g2:#4A7856">'+esc(c.emoji||'🐾')+'</div><div><div class="comment-bubble"><strong>'+esc(c.name)+'</strong><span>'+esc(c.body)+'</span></div><small>'+esc(c.time||'')+'</small></div></div>').join('');
}
function closeComments(){ const b=$('commentBackdrop'), s=$('commentSheet'); if(b) b.classList.remove('show'); if(s) s.classList.remove('show'); }
function sendComment(){
  const inp=$('commentInput'); const body=inp?inp.value.trim():'';
  if(!body) return;
  const id=STATE.commentPost;
  const arr=MOCK_COMMENTS[id]||(MOCK_COMMENTS[id]=[]);
  arr.push({ name:'คุณ', emoji:'🧑‍🦰', body, time:'เมื่อสักครู่' });
  renderComments(arr);
  if(inp) inp.value='';
  const p=FEED_CACHE[id];
  if(p){ p.comments++; const post=$('post-'+id); if(post){ const spans=post.querySelectorAll('.post-stats span'); if(spans[1]) spans[1].textContent='💬 '+p.comments; } }
  if(STATE.mode==='live') API.social.addComment(id,{ body }).catch(()=>{});
  const list=$('commentList'); if(list) list.scrollTop=list.scrollHeight;
}

/* compose post */
function openCompose(){
  const body=$('composeBody'); if(body) body.value='';
  document.querySelectorAll('#screen-feed-compose .compose-author .type-chip').forEach(c=>c.classList.toggle('active', c.dataset.val==='public'));
  resetUploadGrid('composeUpload','composeUploadCount',10,'composeAddPhoto');
  COMPOSE_PHOTOS=0;
  updateComposeBtn();
  go('feed-compose');
}
function updateComposeBtn(){
  const has = val('composeBody') || COMPOSE_PHOTOS>0;
  const f=$('composeFooterBtn'); if(f) f.disabled=!has;
}
async function publishPost(){
  const body=val('composeBody');
  if(!body && COMPOSE_PHOTOS<=0){ toast('เขียนข้อความหรือแนบรูปก่อนโพสต์'); return; }
  const vis=activeValScope('#screen-feed-compose .compose-author')||'public';
  const btn=$('composeFooterBtn'); if(btn) btn.disabled=true;
  if(STATE.mode==='live'){
    try{
      await API.social.createPost({ body, visibility:vis });
      // อัปโหลดรูปจริงเป็นเฟสถัดไป (POST /posts/:id/media)
      toast('โพสต์แล้ว ✓');
      if(btn) btn.disabled=false;
      go('feed'); return;
    }catch(e){ /* fall back to mock */ }
  }
  MOCK_FEED.unshift({ id:'p'+Date.now(), pet:(STATE.currentPet&&STATE.currentPet.name)||'', owner:'คุณ', emoji:'🧑‍🦰', time:'เมื่อสักครู่', body, media:(COMPOSE_PHOTOS>0?COMPOSE_PHOTOS:0), mediaEmoji:'🖼️', likes:0, comments:0, shares:0, liked:false });
  if(btn) btn.disabled=false;
  toast('โพสต์แล้ว ✓');
  go('feed');
}

/* story strip + fullscreen viewer */
const STORY = { trays:[], tray:0, item:0, timer:null };
function renderStoryStrip(){
  const el=$('storyStrip'); if(!el) return;
  let html='<button class="story-item mine" onclick="openMyStory()"><span class="story-ring"><span class="avatar" style="--g1:#8FBF9F;--g2:#4A7856">🧑‍🦰</span><span class="story-add">+</span></span><span>ของคุณ</span></button>';
  html+=MOCK_STORIES.map((s,i)=>'<button class="story-item'+(s.viewed?' viewed':'')+'" onclick="openStory('+i+')"><span class="story-ring"><span class="avatar">'+esc(s.emoji)+'</span></span><span>'+esc(s.name)+'</span></button>').join('');
  el.innerHTML=html;
}
function openMyStory(){ toast('เลือกรูปเพื่อโพสต์สตอรี่ (จำลอง)'); }
function openStory(i){
  STORY.trays=MOCK_STORIES; STORY.tray=i; STORY.item=0;
  if(MOCK_STORIES[i]) MOCK_STORIES[i].viewed=true;
  go('story');
  renderStory();
}
function renderStory(){
  const tray=STORY.trays[STORY.tray]; if(!tray){ storyClose(); return; }
  const item=tray.items[STORY.item]; if(!item){ storyNextTray(); return; }
  setText('storyHeadName', tray.name);
  setText('storyHeadEmoji', tray.emoji);
  setText('storyHeadTime', item.time||'');
  setText('storyMedia', item.emoji||'🐾');
  setText('storyCaption', item.caption||'');
  const pg=$('storyProgress');
  if(pg){
    pg.innerHTML=tray.items.map((_,idx)=>'<div class="story-progress-bar"><div class="story-progress-fill'+(idx<STORY.item?' done':'')+'" data-idx="'+idx+'"></div></div>').join('');
  }
  startStoryTimer();
}
function startStoryTimer(){
  stopStoryTimer();
  const pg=$('storyProgress'); if(!pg) return;
  const fill=pg.querySelector('.story-progress-fill[data-idx="'+STORY.item+'"]');
  if(fill){ fill.classList.remove('done'); void fill.offsetWidth; fill.classList.add('run'); }
  STORY.timer=setTimeout(()=>{ if(fill){ fill.classList.remove('run'); fill.classList.add('done'); } storyNext(); }, 5000);
}
function stopStoryTimer(){ if(STORY.timer){ clearTimeout(STORY.timer); STORY.timer=null; } }
function storyNext(){
  const tray=STORY.trays[STORY.tray]; if(!tray){ storyClose(); return; }
  if(STORY.item < tray.items.length-1){ STORY.item++; renderStory(); }
  else storyNextTray();
}
function storyNextTray(){
  if(STORY.tray < STORY.trays.length-1){ STORY.tray++; STORY.item=0; if(STORY.trays[STORY.tray]) STORY.trays[STORY.tray].viewed=true; renderStory(); }
  else storyClose();
}
function storyPrev(){
  if(STORY.item>0){ STORY.item--; renderStory(); }
  else if(STORY.tray>0){ STORY.tray--; STORY.item=0; renderStory(); }
  else renderStory();
}
function storyClose(){ stopStoryTimer(); go('feed'); }
function storyHold(hold){
  if(hold){ stopStoryTimer(); }
  else { startStoryTimer(); }
}

/* ============================================================
   DARK MODE
   ============================================================ */
function toggleTheme(){
  document.body.classList.toggle('dark');
}
$('themeToggle').addEventListener('click', toggleTheme);

/* ============================================================
   INIT
   ============================================================ */
(async function init(){
  // เติม dropdown เริ่มต้น
  fillBlood($('sosBlood'), 'dog');
  fillBlood($('obBlood'), 'dog');
  const ring = $('rvRing');
  if(ring){ ring.style.width='130px'; ring.style.height='130px'; }
  selectClinic(0);

  // ฟีเจอร์ใหม่: เติมหมวดหมู่ประกาศ + ผูก listener ปุ่มบันทึก/โพสต์ให้ enable ตามเนื้อหา
  fillAdCategories();
  const diaryBodyEl = $('diaryBody'); if(diaryBodyEl) diaryBodyEl.addEventListener('input', updateDiarySaveBtn);
  const composeBodyEl = $('composeBody'); if(composeBodyEl) composeBodyEl.addEventListener('input', updateComposeBtn);

  setMode('demo', 'กำลังตรวจสอบ…');

  // ตรวจว่ามี backend ไหม
  const on = await API.ping();
  STATE.online = on;

  if(on){
    if(API.isAuthed()){
      try{
        await API.auth.me();          // token ยังใช้ได้
        STATE.mode='live'; setMode('live','LIVE');
        await afterLogin();
        go('home');
      }catch(_){
        STATE.mode='live'; setMode('live','LIVE');
        go('login');
      }
    }else{
      STATE.mode='live'; setMode('live','LIVE');
      go('login');
    }
  }else{
    // backend ไม่ตอบ -> โหมด DEMO ด้วยข้อมูลจำลอง (เปิดไฟล์เดี่ยว ๆ ก็ใช้ได้)
    STATE.mode='demo'; setMode('demo','DEMO (ออฟไลน์)');
    go('home');
  }
})();
