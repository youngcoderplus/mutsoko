const reviewList = document.querySelector('#review-list');
const verificationPanel = document.querySelector('.verification-panel');

function showAdminMessage(message) {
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

async function apiRequest(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers
    }
  });

  const result = await response.json().catch(() => ({}));

  if (response.status === 401 || response.status === 403) {
    window.location.href = '/index.html';
    throw new Error('Admin sign-in is required.');
  }

  if (!response.ok) {
    throw new Error(result.error || 'The request could not be completed.');
  }

  return result;
}

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function createReviewCard(product) {
  const card = makeElement('article', 'review-card');

  const imageBox = makeElement('div', 'review-image');
  const image = document.createElement('img');
  image.src = product.imageUrl;
  image.alt = product.name;
  image.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;';

  const privateLabel = makeElement('span', '', 'PRIVATE PHOTO');
  privateLabel.style.zIndex = '1';
  imageBox.append(image, privateLabel);

  const content = makeElement('div', 'review-content');

  const meta = makeElement('div', 'review-meta');
  const pending = makeElement('span', 'status-badge status-review');
  pending.append(makeElement('i', ''), document.createTextNode(' Pending review'));
  const submitted = product.created_at
    ? new Date(product.created_at).toLocaleString()
    : 'Recently submitted';
  meta.append(pending, makeElement('span', '', submitted));

  content.append(
    meta,
    makeElement('h3', '', product.name),
    makeElement('p', 'review-description', product.description || 'No description provided.')
  );

  const facts = makeElement('div', 'review-facts');
  const category = makeElement('span');
  category.append(
    makeElement('small', '', 'CATEGORY'),
    document.createTextNode(product.category)
  );

  const price = makeElement('span');
  price.append(
    makeElement('small', '', 'ASKING PRICE'),
    document.createTextNode(`KSh ${Number(product.price).toLocaleString()}`)
  );

  facts.append(category, price);
  content.append(facts);

  const seller = makeElement('div', 'review-seller');
  seller.append(
    makeElement('span', 'seller-avatar peach', (product.seller_name || 'S').slice(0, 1))
  );

  const sellerDetails = makeElement('span');
  sellerDetails.append(
    makeElement('strong', '', product.seller_name || 'Seller'),
    makeElement(
      'small',
      '',
      product.seller_verification_status === 'verified'
        ? 'Seller · Verified'
        : 'Seller · Not verified'
    )
  );

  seller.append(sellerDetails);
  content.append(seller);

  const actions = makeElement('div', 'review-actions');

  const rejectButton = makeElement('button', 'button button-secondary', 'Decline');
  rejectButton.type = 'button';
  rejectButton.addEventListener('click', () => reviewProduct(product.id, 'reject'));

  const approveButton = makeElement('button', 'button button-primary', 'Approve listing ✓');
  approveButton.type = 'button';
  approveButton.addEventListener('click', () => reviewProduct(product.id, 'approve'));

  actions.append(rejectButton, approveButton);
  content.append(actions);
  card.append(imageBox, content);

  return card;
}

async function reviewProduct(productId, decision) {
  let reason;

  if (decision === 'reject') {
    reason = window.prompt('Optional: tell the seller why this listing was declined.');
    if (reason === null) return;
  }

  try {
    await apiRequest(`/api/admin/products/${productId}/${decision}`, {
      method: 'POST',
      body: JSON.stringify({ reason })
    });

    showAdminMessage(decision === 'approve' ? 'Listing approved.' : 'Listing declined.');
    await loadAdminData();
  } catch (error) {
    showAdminMessage(error.message);
  }
}

function createVerificationRow(seller) {
  const row = makeElement('div', 'verification-row');

  row.append(makeElement('span', 'seller-avatar lilac', (seller.name || 'S').slice(0, 1)));

  const details = makeElement('div');
  details.append(
    makeElement('strong', '', seller.name),
    makeElement('small', '', `${seller.email} · ${seller.phone || 'No phone provided'}`)
  );
  row.append(details);

  const approveButton = makeElement('button', 'button button-primary', 'Verify');
  approveButton.type = 'button';
  approveButton.addEventListener('click', () => reviewSeller(seller.id, 'approve'));

  const rejectButton = makeElement('button', 'button button-secondary', 'Decline');
  rejectButton.type = 'button';
  rejectButton.addEventListener('click', () => reviewSeller(seller.id, 'reject'));

  row.append(approveButton, rejectButton);
  return row;
}

async function reviewSeller(sellerId, decision) {
  try {
    await apiRequest(`/api/admin/sellers/${sellerId}/verification`, {
      method: 'POST',
      body: JSON.stringify({ decision })
    });

    showAdminMessage(decision === 'approve' ? 'Seller verified.' : 'Request declined.');
    await loadAdminData();
  } catch (error) {
    showAdminMessage(error.message);
  }
}

async function loadAdminData() {
  if (!reviewList || !verificationPanel) {
    console.error('Admin review containers are missing from admin.html.');
    return;
  }

  try {
    const [productResult, sellerResult] = await Promise.all([
      apiRequest('/api/admin/products/pending'),
      apiRequest('/api/admin/sellers/verification-requests')
    ]);

    reviewList.replaceChildren();

    const products = productResult.products || [];
    if (products.length === 0) {
      reviewList.append(makeElement('p', 'empty-state', 'No product listings are waiting for review.'));
    } else {
      products.forEach(product => reviewList.append(createReviewCard(product)));
    }

    verificationPanel.querySelectorAll('.verification-row').forEach(row => row.remove());

    const sellers = sellerResult.sellers || [];
    if (sellers.length === 0) {
      verificationPanel.append(
        makeElement('p', 'empty-state', 'No seller verification requests are waiting.')
      );
    } else {
      sellers.forEach(seller => verificationPanel.append(createVerificationRow(seller)));
    }

    // Update the first two dashboard numbers from live review data.
    const stats = document.querySelectorAll('.admin-stats .stat-card strong');
    if (stats[0]) stats[0].textContent = String(products.length);
    if (stats[1]) stats[1].textContent = String(sellers.length);
    if (stats[2]) stats[2].textContent = '—';
    if (stats[3]) stats[3].textContent = '—';
  } catch (error) {
    showAdminMessage(error.message);
  }
}

loadAdminData();