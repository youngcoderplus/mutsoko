const productGrid = document.querySelector('#product-grid');

let products = [];
let selectedCategory = 'All';

function addText(parent, tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = text ?? '';
  parent.append(element);
  return element;
}

function createProductCard(product) {
  const card = document.createElement('article');
  card.className = 'product-card';
  card.dataset.category = product.category || 'Other';

  const art = document.createElement('div');
  art.className = 'product-art product-art-green';

  if (product.imageUrl) {
    const image = document.createElement('img');
    image.src = product.imageUrl;
    image.alt = product.name;
    image.loading = 'lazy';
    image.style.cssText = 'width:100%;height:100%;object-fit:cover;';
    art.append(image);
  } else {
    addText(art, 'span', 'product-emoji', '✦');
  }

  card.append(art);

  const info = document.createElement('div');
  info.className = 'product-info';

  const titleRow = document.createElement('div');
  titleRow.className = 'product-title-row';
  addText(titleRow, 'h3', '', product.name);
  addText(titleRow, 'strong', '', `KSh ${Number(product.price).toLocaleString()}`);
  info.append(titleRow);

  addText(
    info,
    'p',
    '',
    `${product.category || 'Other'}${product.description ? ` · ${product.description}` : ''}`
  );

  const sellerLine = document.createElement('div');
  sellerLine.className = 'seller-line';

  const sellerName = product.seller?.name || 'Community seller';
  addText(sellerLine, 'span', 'seller-avatar sage', sellerName.slice(0, 1));
  addText(sellerLine, 'span', '', sellerName);

  if (product.seller?.verified) {
    addText(sellerLine, 'span', 'verified-dot', '✓');
  }

  info.append(sellerLine);

  const purchaseButton = addText(info, 'button', 'purchase-button', 'Purchase');
  purchaseButton.type = 'button';
  purchaseButton.dataset.purchaseProduct = '';
  purchaseButton.dataset.productId = String(product.id);

  card.append(info);
  return card;
}

function renderProducts() {
  if (!productGrid) return;

  const search = document.querySelector('#product-search')?.value
    .trim()
    .toLowerCase() || '';

  const visibleProducts = products.filter(product => {
    const categoryMatches =
      selectedCategory === 'All' ||
      product.category?.toLowerCase() === selectedCategory.toLowerCase();

    const searchText =
      `${product.name} ${product.description || ''} ${product.category || ''}`.toLowerCase();

    return categoryMatches && searchText.includes(search);
  });

  productGrid.replaceChildren();

  for (const product of visibleProducts) {
    productGrid.append(createProductCard(product));
  }

  let emptyMessage = document.querySelector('#buyer-empty-message');

  if (visibleProducts.length === 0) {
    if (!emptyMessage) {
      emptyMessage = document.createElement('p');
      emptyMessage.id = 'buyer-empty-message';
      emptyMessage.className = 'empty-state';
      productGrid.after(emptyMessage);
    }

    emptyMessage.textContent = products.length
      ? 'No products match your search or category.'
      : 'There are no approved products yet.';
    emptyMessage.hidden = false;
  } else if (emptyMessage) {
    emptyMessage.hidden = true;
  }
}

async function loadProducts() {
  if (!productGrid) {
    console.error('Could not find #product-grid in buyer.html.');
    return;
  }

  productGrid.textContent = 'Loading products…';

  try {
    const response = await fetch('/api/products');
    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || 'Could not load products.');
    }

    products = Array.isArray(result.products) ? result.products : [];
    renderProducts();

    // Resume a purchase after the buyer signs in.
    const pendingId = new URLSearchParams(window.location.search).get('purchase');
    if (pendingId && /^\d+$/.test(pendingId)) {
      const pendingProduct = products.find(
        product => String(product.id) === pendingId
      );

      if (pendingProduct) {
        const button = productGrid.querySelector(
          `[data-purchase-product][data-product-id="${pendingId}"]`
        );

        if (button) startPurchase(pendingId, button);
      }
    }
  } catch (error) {
    productGrid.textContent = error.message || 'Could not load products.';
  }
}

async function startPurchase(productId, button) {
  button.disabled = true;

  try {
    const response = await fetch('/api/contact-attempts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ productId })
    });

    const result = await response.json();

    if (response.status === 401) {
      window.location.href =
        `/index.html?purchase=${encodeURIComponent(productId)}`;
      return;
    }

    if (!response.ok) {
      throw new Error(result.error || 'Could not contact the seller.');
    }

    window.location.href = result.whatsappUrl;
  } catch (error) {
    window.alert(error.message || 'Could not contact the seller.');
    button.disabled = false;
  }
}

// Handles Purchase buttons, including cards added after products load.
document.addEventListener('click', event => {
  const button = event.target.closest('[data-purchase-product]');
  if (!button) return;

  startPurchase(button.dataset.productId, button);
});

// Keep your existing category buttons and search box working.
document.querySelectorAll('[data-category]').forEach(button => {
  button.addEventListener('click', () => {
    selectedCategory = button.dataset.category;
    document.querySelectorAll('[data-category]').forEach(item => {
      item.classList.toggle('selected', item === button);
    });
    renderProducts();
  });
});

document.querySelector('#product-search')?.addEventListener('input', renderProducts);

loadProducts();