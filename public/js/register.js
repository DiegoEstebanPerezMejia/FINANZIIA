const form = document.getElementById('form');
const msg = document.getElementById('msg');
const go = document.getElementById('go');

// Si el registro está deshabilitado, regresa al inicio de sesión; si ya hay sesión, entra directo
api('/api/config').then((c) => { if (!c.registration) location.href = '/login.html'; }).catch(() => {});
api('/api/me').then((me) => { location.href = me.role === 'admin' ? '/admin.html' : '/app.html'; }).catch(() => {});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  showMsg(msg, '');
  if (form.password.value !== form.password2.value) return showMsg(msg, 'Las contraseñas no coinciden');
  go.disabled = true;
  try {
    await api('/api/register', {
      method: 'POST',
      body: {
        company_name: form.company_name.value,
        username: form.username.value,
        password: form.password.value,
        website: form.website.value,
      },
    });
    location.href = '/app.html';
  } catch (err) {
    showMsg(msg, err.message);
    go.disabled = false;
  }
});
