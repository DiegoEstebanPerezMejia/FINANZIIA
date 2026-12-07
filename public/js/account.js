// Mi cuenta: nombre de la empresa
(function () {
  const el = (id) => document.getElementById(id);
  const dlg = el('accDlg');

  el('accBtn').onclick = async () => {
    showMsg(el('accMsg'), '');
    try {
      const a = await api('/api/account');
      el('accCompany').value = a.company_name || '';
      dlg.showModal();
    } catch (err) { alert(err.message); }
  };
  el('accCancel').onclick = () => dlg.close();
  el('accSave').onclick = async () => {
    const msg = el('accMsg');
    try {
      await api('/api/account', { method: 'PATCH', body: { company_name: el('accCompany').value } });
      const me = window.appState.me;
      if (me) { me.company_name = el('accCompany').value.trim(); el('who').textContent = `${me.company_name} (${me.username})`; }
      showMsg(msg, 'Datos guardados.', true);
    } catch (err) { showMsg(msg, err.message); }
  };
})();
