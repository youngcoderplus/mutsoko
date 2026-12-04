const listingForm = document.querySelector('#listing-form');
const listingTable = document.querySelector('#seller-listing-table');
const listingDialog = document.querySelector('#listing-dialog');

function showSellerMessage(message) {
  const toast = document.querySelector('#toast');

  if (!toast) {
    window.alert(message);
    return;
  }

  toast.textContent = message;
  toast.hidden = false;
  toast.classList.add('visible');

  window.setTimeout(() => {
    toast.hidden = true;
    toast.classList.remove('visible');
  }, 3500);
}

function statusLabel(status) {
  const labels = {
    approved: ['Live', 'status-live'],
    pending: ['In review', 'status-review'],
    rejected: ['Rejected', 'status-rejected'],
    removed: ['Removed', '']
  };

  return labels[status] || [status, ''];
}

function createListingRow(product) {
  const row = document.createElement('article');
  row.className = 'seller-listing-row';

  const itemCell = document.createElement('div');
  itemCell.className = 'listing-item-cell';

  const icon = document.createElement('span');
  icon.className = 'mini-product mini-tote';
  icon.textContent = '✦';

  const details = document.createElement('div');
  const name = document.createElement('strong');
  name.textContent = product.name;
  const category = document.createElement('small');
  category.textContent = product.category;
  details.append(name, category);
  itemCell.append(icon, details);

  const price = document.createElement('strong');
  price.textContent = `KSh ${Number(product.price).toLocaleString()}`;

  const [label, statusClass] = statusLabel(product.status);
  const status = document.createElement('span');
  status.className = `status-badge ${statusClass}`;
  status.textContent = label;

  const date = document.createElement('span');
  date.className = 'row-date';
  date.textContent = product.created_at
    ? new Date(product.created_at).toLocaleDateString()
    : '';

  const removeButton = document.createElement('button');
  removeButton.className = 'more-button';
  removeButton.type = 'button';
  removeButton.textContent = product.status === 'removed' ? '' : 'Remove';
  removeButton.disabled = product.status === 'removed';
  removeButton.setAttribute('aria-label', `Remove ${product.name}`);
  removeButton.addEventListener('click', () => removeListing(product.id));

  row.append(itemCell, price, status, date, removeButton);
  row.dataset.status = product.status;

  return row;
}

async function loadSellerListings() {
  if (!listingTable) {
    console.error('Could not find #seller-listing-table in seller.html.');
    return;
  }

  try {
    const response = await fetch('/api/products/mine', {
      credentials: 'same-origin'
    });

    if (response.status === 401 || response.status === 403) {
      window.location.href = '/index.html';
      return;
    }

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || 'Could not load your listings.');
    }

    // Keep the table header and replace only its old sample rows.
    listingTable.querySelectorAll('.seller-listing-row').forEach(row => row.remove());

    for (const product of result.products || []) {
      listingTable.append(createListingRow(product));
    }

    const count = document.querySelector('#listing-count');
    if (count) count.textContent = String((result.products || []).length);
  } catch (error) {
    showSellerMessage(error.message || 'Could not load your listings.');
  }
}

if (listingForm) {
  listingForm.addEventListener('submit', async event => {
    event.preventDefault();

    const photoInput = document.querySelector('#item-photo');
    const photo = photoInput?.files?.[0];

    if (!photo) {
      showSellerMessage('Choose a product photo first.');
      return;
    }

    const formData = new FormData();
    formData.append('name', document.querySelector('#item-name').value.trim());
    formData.append('description', document.querySelector('#item-description').value.trim());
    formData.append('category', document.querySelector('#item-category').value);
    formData.append('price', document.querySelector('#item-price').value);
    formData.append('photo', photo);

    const submitButton = document.querySelector('#submit-listing');
    if (submitButton) submitButton.disabled = true;

    try {
      const response = await fetch('/api/products', {
        method: 'POST',
        credentials: 'same-origin',
        body: formData
      });

      const result = await response.json();

      if (response.status === 401 || response.status === 403) {
        window.location.href = '/index.html';
        return;
      }

      if (!response.ok) {
        throw new Error(result.error || 'Could not submit the listing.');
      }

      listingForm.reset();
      listingDialog?.close();
      showSellerMessage('Listing sent for admin review.');
      await loadSellerListings();
    } catch (error) {
      showSellerMessage(error.message || 'Could not submit the listing.');
    } finally {
      if (submitButton) submitButton.disabled = false;
    }
  });
}

async function removeListing(productId) {
  if (!window.confirm('Remove this listing?')) return;

  try {
    const response = await fetch(`/api/products/${productId}`, {
      method: 'DELETE',
      credentials: 'same-origin'
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || 'Could not remove the listing.');
    }

    showSellerMessage('Listing removed.');
    await loadSellerListings();
  } catch (error) {
    showSellerMessage(error.message || 'Could not remove the listing.');
  }
}

loadSellerListings();




const verificationButton = document.querySelector('#request-verification');

async function loadVerificationStatus() {
  if (!verificationButton) return;

  try {
    const response = await fetch('/api/sellers/me', {
      credentials: 'same-origin'
    });

    if (!response.ok) {
      verificationButton.textContent = 'Sign in as a seller';
      verificationButton.disabled = true;
      return;
    }

    const result = await response.json();
    const status = result.seller.seller_verification_status;

    if (status === 'verified') {
      verificationButton.textContent = 'Seller verified ✓';
      verificationButton.disabled = true;
    } else if (status === 'pending') {
      verificationButton.textContent = 'Request pending';
      verificationButton.disabled = true;
    } else {
      verificationButton.textContent = 'Request verification';
      verificationButton.disabled = false;
    }
  } catch (error) {
    console.error('Could not load verification status:', error);
  }
}

verificationButton?.addEventListener('click', async () => {
  verificationButton.disabled = true;

  try {
    const response = await fetch('/api/sellers/verification-request', {
      method: 'POST',
      credentials: 'same-origin'
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || 'Could not send the request.');
    }

    await loadVerificationStatus();
  } catch (error) {
    window.alert(error.message || 'Could not send the request.');
    verificationButton.disabled = false;
  }
});

loadVerificationStatus();

