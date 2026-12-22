function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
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

function statusClass(status) {
  if (status === 'approved') return 'status-live';
  if (status === 'pending') return 'status-review';
  if (status === 'rejected') return 'status-rejected';
  return '';
}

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

function appendProduct(product) {
  const row = makeElement('article', 'admin-item');

  if (product.status !== 'removed' && product.imageUrl) {
    const image = document.createElement('img');
    image.src = product.imageUrl;
    image.alt = product.name;
    row.append(image);
  } else {
    row.append(makeElement('span', 'admin-item-image-placeholder', '✦'));
  }

  const info = makeElement('div', 'admin-item-info');
  info.append(
    makeElement('strong', '', product.name),
    makeElement(
      'small',
      '',
      `${product.seller_name} · ${product.seller_email}`
    ),
    makeElement(
      'small',
      '',
      `${product.category} · KSh ${Number(product.price).toLocaleString()}`
    )
  );
  row.append(info);

  row.append(
    makeElement('span', `status-badge ${statusClass(product.status)}`, product.status)
  );

  const actions = makeElement('div', 'admin-item-actions');

  if (product.status === 'pending') {
    const approve = makeElement('button', 'button button-primary', 'Approve');
    approve.type = 'button';
    approve.addEventListener('click', async () => {
      try {
        await apiRequest(`/api/admin/products/${product.id}/approve`, {
          method: 'POST'
        });
        await loadProducts();
        showAdminMessage('Product approved.');
      } catch (error) {
        showAdminMessage(error.message);
      }
    });
    actions.append(approve);

    const reject = makeElement('button', 'button button-secondary', 'Decline');
    reject.type = 'button';
    reject.addEventListener('click', async () => {
      const reason = window.prompt('Optional reason for declining this product.');
      if (reason === null) return;

      try {
        await apiRequest(`/api/admin/products/${product.id}/reject`, {
          method: 'POST',
          body: JSON.stringify({ reason })
        });
        await loadProducts();
        showAdminMessage('Product declined.');
      } catch (error) {
        showAdminMessage(error.message);
      }
    });
    actions.append(reject);
  }

  const remove = makeElement('button', 'button button-secondary', 'Remove');
  remove.type = 'button';
  remove.addEventListener('click', async () => {
    if (!window.confirm(`Remove "${product.name}" from the marketplace?`)) return;

    try {
      await apiRequest(`/api/admin/products/${product.id}`, {
        method: 'DELETE'
      });
      await loadProducts();
      showAdminMessage('Product removed from the list.');
    } catch (error) {
      showAdminMessage(error.message);
    }
  });

  actions.append(remove);
  row.append(actions);
  document.querySelector('#all-products-list').append(row);
}

async function loadProducts() {
  const list = document.querySelector('#all-products-list');

  try {
    const result = await apiRequest('/api/admin/products');
    const products = result.products || [];

    list.replaceChildren();
    document.querySelector('#product-count').textContent = String(products.length);

    if (products.length === 0) {
      list.append(makeElement('p', 'empty-state', 'No products are listed.'));
      return;
    }

    products.forEach(appendProduct);
  } catch (error) {
    list.replaceChildren(makeElement('p', 'empty-state', error.message));
  }
}

async function loadAccounts() {
  const list = document.querySelector('#all-accounts-list');

  try {
    const result = await apiRequest('/api/admin/accounts');
    const accounts = result.accounts || [];

    list.replaceChildren();
    document.querySelector('#account-count').textContent =
      String(accounts.length);

    if (accounts.length === 0) {
      list.append(makeElement('p', 'empty-state', 'No accounts found.'));
      return;
    }

    for (const account of accounts) {
      const row = makeElement('article', 'admin-item');
      row.append(makeElement('span', 'admin-item-image-placeholder', '♙'));

      const info = makeElement('div', 'admin-item-info');
      info.append(
        makeElement('strong', '', account.name),
        makeElement('small', '', account.email),
        makeElement(
          'small',
          '',
          `${account.phone || 'No phone'} · ${account.role}`
        )
      );

      const statusClass =
        account.account_status === 'active' ? 'status-live' : 'status-rejected';

      row.append(
        info,
        makeElement('span', `status-badge ${statusClass}`, account.account_status)
      );

      // Only seller accounts get a pause/unpause control.
      if (account.role === 'seller') {
        const button = makeElement(
          'button',
          'button button-secondary',
          account.account_status === 'suspended'
            ? 'Unpause account'
            : 'Pause account'
        );

        button.type = 'button';

        button.addEventListener('click', async () => {
          const nextStatus =
            account.account_status === 'suspended' ? 'active' : 'suspended';

          const actionText =
            nextStatus === 'suspended' ? 'pause' : 'unpause';

          if (!window.confirm(`${actionText} ${account.name}'s seller account?`)) {
            return;
          }

          try {
            await apiRequest(`/api/admin/accounts/${account.id}/status`, {
              method: 'PATCH',
              body: JSON.stringify({ accountStatus: nextStatus })
            });

            showAdminMessage(
              nextStatus === 'suspended'
                ? 'Seller account paused.'
                : 'Seller account unpaused.'
            );

            await loadAccounts();
          } catch (error) {
            showAdminMessage(error.message);
          }
        });

        const actions = makeElement('div', 'admin-item-actions');
        actions.append(button);
        row.append(actions);
      }

      list.append(row);
    }
  } catch (error) {
    list.replaceChildren(makeElement('p', 'empty-state', error.message));
  }
}

async function loadVerificationRequests() {
  const list = document.querySelector('#verification-list');

  try {
    const result = await apiRequest('/api/admin/sellers/verification-requests');
    const sellers = result.sellers || [];

    list.replaceChildren();
    document.querySelector('#verification-count').textContent = String(sellers.length);

    if (sellers.length === 0) {
      list.append(makeElement('p', 'empty-state', 'No seller requests are waiting.'));
      return;
    }

    for (const seller of sellers) {
      const row = makeElement('article', 'admin-item');
      row.append(makeElement('span', 'admin-item-image-placeholder', '♙'));

      const info = makeElement('div', 'admin-item-info');
      info.append(
        makeElement('strong', '', seller.name),
        makeElement('small', '', seller.email),
        makeElement('small', '', seller.phone || 'No phone provided')
      );
      row.append(info);

      const actions = makeElement('div', 'admin-item-actions');

      for (const decision of ['approve', 'reject']) {
        const button = makeElement(
          'button',
          decision === 'approve' ? 'button button-primary' : 'button button-secondary',
          decision === 'approve' ? 'Verify' : 'Decline'
        );

        button.type = 'button';
        button.addEventListener('click', async () => {
          try {
            await apiRequest(`/api/admin/sellers/${seller.id}/verification`, {
              method: 'POST',
              body: JSON.stringify({ decision })
            });
            await loadVerificationRequests();
            showAdminMessage(
              decision === 'approve' ? 'Seller verified.' : 'Request declined.'
            );
          } catch (error) {
            showAdminMessage(error.message);
          }
        });

        actions.append(button);
      }

      row.append(actions);
      list.append(row);
    }
  } catch (error) {
    list.replaceChildren(makeElement('p', 'empty-state', error.message));
  }
}

document.querySelectorAll('.admin-tab').forEach(button => {
  button.addEventListener('click', () => {
    document.querySelectorAll('.admin-tab').forEach(tab => {
      tab.classList.toggle('active', tab === button);
    });

    document.querySelectorAll('.admin-panel').forEach(panel => {
      panel.hidden = panel.id !== `panel-${button.dataset.panel}`;
    });
  });
});

loadProducts();
loadAccounts();
loadVerificationRequests();