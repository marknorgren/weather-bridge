'use strict';
const feedback = document.getElementById('copy-status');
let feedbackTimer;
document.querySelectorAll('[data-copy]').forEach(button => {
  button.addEventListener('click', async () => {
    const example = document.getElementById(button.dataset.copy);
    try {
      await navigator.clipboard.writeText(example.textContent);
      feedback.textContent = 'Copied to clipboard';
    } catch {
      window.getSelection()?.selectAllChildren(example);
      feedback.textContent = 'Clipboard unavailable. Copy the selected text manually.';
    }
    clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => { feedback.textContent = ''; }, 4000);
  });
});
