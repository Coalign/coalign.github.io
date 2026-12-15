(() => {
  const form = document.getElementById('updates-form');
  const input = document.getElementById('signup-email');
  const submit = document.getElementById('signup-submit');
  const label = submit.querySelector('.submit-label');
  const error = document.getElementById('signup-error');
  const success = document.getElementById('signup-success');
  const idleLabel = label.textContent;
  let submitting = false;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submitting || !form.reportValidity()) return;
    if (form.dataset.signupMode === 'email') {
      const body = `Please add ${input.value.trim()} to the Coalign updates list.\n\nI would like to receive product news and development updates from Coalign.`;
      const emailLink = document.getElementById('signup-email-request');
      emailLink.href = `mailto:shanjanuary@gmail.com?subject=${encodeURIComponent('Coalign updates signup')}&body=${encodeURIComponent(body)}`;
      emailLink.hidden = false;
      success.querySelector('h2').textContent = 'Send your email to finish.';
      success.querySelector('p').textContent = 'Your signup request opens in your mail app. Send that email to ask for Coalign updates. Your address hasn’t been added automatically.';
      form.hidden = true; success.hidden = false; success.focus();
      window.location.assign(emailLink.href);
      return;
    }
    submitting = true; submit.disabled = true; label.textContent = 'Saving…';
    form.classList.add('is-submitting'); error.hidden = true;
    input.removeAttribute('aria-invalid');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(form.action, {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({email:input.value.trim(), website:form.elements.website.value}),
        signal:controller.signal,
      });
      if (!response.ok) {
        if (response.status === 400) {
          input.setAttribute('aria-invalid', 'true');
          throw new Error('Please enter a valid email address.');
        }
        throw new Error('We couldn’t save your signup. Please try again, or email the team below.');
      }
      const result = await response.json();
      if (result.saved !== true) throw new Error('We couldn’t save your signup. Please try again.');
      form.hidden = true; success.hidden = false; success.focus();
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) success.animate(
        [{opacity:.3, transform:'translateY(8px)'},{opacity:1, transform:'translateY(0)'}],
        {duration:350, easing:'cubic-bezier(.16,1,.3,1)'});
    } catch (failure) {
      error.textContent = failure.name === 'AbortError' ? 'The request took too long. Please try again.' : (['TypeError', 'SyntaxError'].includes(failure.name) ? 'We couldn’t save your signup. Please try again, or email the team below.' : (failure.message || 'We couldn’t save your signup. Please try again.'));
      error.hidden = false;
    } finally {
      clearTimeout(timeout); submitting = false; submit.disabled = false;
      label.textContent = idleLabel; form.classList.remove('is-submitting');
    }
  });
  input.addEventListener('input', () => { input.removeAttribute('aria-invalid'); error.hidden = true; });
  document.getElementById('signup-reset').addEventListener('click', () => {
    success.hidden = true; form.hidden = false; form.reset(); document.getElementById('signup-email-request').hidden = true; input.focus();
  });
})();
