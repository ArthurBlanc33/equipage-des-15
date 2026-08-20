const $ = selector => document.querySelector(selector);
const photo = $('#photo');
const send = $('#send');
let selectedDataUrl = null;

function render(data) {
  $('#count').textContent = data.count;
  $('#progress').style.width = `${Math.min(100, data.count / data.required * 100)}%`;
  const left = Math.max(0, data.required - data.count);
  $('#remaining').textContent = data.unlocked ? 'Le cercle est complet.' : `${left} photo${left > 1 ? 's' : ''} encore nécessaire${left > 1 ? 's' : ''}.`;
  if (data.alreadySubmitted) {
    $('#picker').hidden = true;
    send.hidden = true;
    $('#message').textContent = 'Merci ! Ce téléphone a déjà participé.';
  }
  if (data.unlocked) {
    $('#picker').hidden = true;
    send.hidden = true;
    $('#secret').hidden = false;
    $('#phrase').textContent = data.phrase;
  }
}

async function refresh() {
  const response = await fetch('/api/status');
  render(await response.json());
}

photo.addEventListener('change', () => {
  const file = photo.files[0];
  if (!file) return;
  if (file.size > 8 * 1024 * 1024) {
    $('#message').textContent = 'Cette photo dépasse 8 Mo.';
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    selectedDataUrl = reader.result;
    $('#preview').src = selectedDataUrl;
    $('#preview').classList.add('visible');
    send.hidden = false;
    $('#message').textContent = '';
  };
  reader.readAsDataURL(file);
});

send.addEventListener('click', async () => {
  if (!selectedDataUrl) return;
  send.disabled = true;
  send.textContent = 'Envoi…';
  try {
    const response = await fetch('/api/photo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ photo: selectedDataUrl })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Envoi impossible.');
    render(data);
  } catch (error) {
    $('#message').textContent = error.message;
    send.disabled = false;
    send.textContent = 'Réessayer';
  }
});

refresh().catch(() => $('#message').textContent = 'Connexion au serveur impossible.');

$('#showQr').addEventListener('click', () => $('#qrDialog').showModal());
$('#closeQr').addEventListener('click', () => $('#qrDialog').close());
$('#qrDialog').addEventListener('click', event => {
  if (event.target === $('#qrDialog')) $('#qrDialog').close();
});
