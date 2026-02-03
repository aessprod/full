// Placeholder SVG для демонстрации
const createPlaceholder = (text) => {
    const svg = `<svg width="1000" height="1333" xmlns="http://www.w3.org/2000/svg">
        <defs>
            <linearGradient id="grad${text.replace(/\s/g, '')}" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" style="stop-color:#8B0000;stop-opacity:1" />
                <stop offset="100%" style="stop-color:#5C0000;stop-opacity:1" />
            </linearGradient>
        </defs>
        <rect width="1000" height="1333" fill="url(#grad${text.replace(/\s/g, '')})"/>
        <text x="500" y="650" font-family="Arial, sans-serif" font-size="50" font-weight="bold" fill="white" text-anchor="middle">FLEEXSTORE</text>
        <text x="500" y="720" font-family="Arial, sans-serif" font-size="35" fill="rgba(255,255,255,0.9)" text-anchor="middle">${text}</text>
    </svg>`;
    return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
};

// Состояние приложения
let products = { jeans: [], zipHoodie: [] };
let isAdmin = false;
let salesData = [];

// СКРЫТЫЙ ПАРОЛЬ АДМИНА (хеш SHA-256 от "admin123")
const ADMIN_PASSWORD_HASH = "240be518fabd2724ddb6f04eeb1da5967448d7e831c08c8fa822809f74c720a9";

// Функция хеширования пароля
async function hashPassword(password) {
    const encoder = new TextEncoder();
    const data = encoder.encode(password);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    return hashHex;
}

// ============================================================
// SUPABASE ИНТЕГРАЦИЯ
// ============================================================

function waitForSupabase() {
    return new Promise((resolve) => {
        const checkSupabase = setInterval(() => {
            if (window.supabase) {
                clearInterval(checkSupabase);
                resolve();
            }
        }, 100);
    });
}

async function saveProductsToSupabase() {
    try {
        await waitForSupabase();
        console.log('💾 Сохранение товаров в Supabase...');
        
        // Удаляем все старые товары
        await window.supabase.from('products').delete().neq('id', 0);
        
        // Сохраняем jeans
        for (const product of products.jeans) {
            const { error } = await window.supabase.from('products').insert([{
                product_id: product.id,
                name: product.name,
                price: product.price,
                category: 'jeans',
                images: product.images
            }]);
            
            if (error) {
                console.error('Ошибка сохранения jeans товара:', error);
            }
        }
        
        // Сохраняем zip-hoodie
        for (const product of products.zipHoodie) {
            const { error } = await window.supabase.from('products').insert([{
                product_id: product.id,
                name: product.name,
                price: product.price,
                category: 'zip-hoodie',
                images: product.images
            }]);
            
            if (error) {
                console.error('Ошибка сохранения zip-hoodie товара:', error);
            }
        }
        
        console.log('✅ Товары сохранены в Supabase');
    } catch (error) {
        console.error('❌ Ошибка сохранения:', error);
    }
}

async function loadProductsFromSupabase() {
    try {
        await waitForSupabase();
        console.log('📦 Загрузка товаров из Supabase...');
        
        const { data, error } = await window.supabase
            .from('products')
            .select('*')
            .order('created_at', { ascending: true });
        
        if (error) throw error;
        
        if (data && data.length > 0) {
            products.jeans = [];
            products.zipHoodie = [];
            
            data.forEach(item => {
                const product = {
                    id: item.product_id,
                    name: item.name,
                    price: item.price,
                    category: item.category,
                    images: item.images
                };
                
                if (item.category === 'jeans') {
                    products.jeans.push(product);
                } else if (item.category === 'zip-hoodie') {
                    products.zipHoodie.push(product);
                }
            });
            
            console.log('✅ Товары загружены:', {
                jeans: products.jeans.length,
                zipHoodie: products.zipHoodie.length
            });
        } else {
            console.log('⚠️ Товаров в базе нет');
            products.jeans = [];
            products.zipHoodie = [];
        }
    } catch (error) {
        console.error('❌ Ошибка загрузки:', error);
        products.jeans = [];
        products.zipHoodie = [];
    }
}

async function subscribeToProducts() {
    try {
        await waitForSupabase();
        
        window.supabase
            .channel('products-changes')
            .on('postgres_changes', 
                { event: '*', schema: 'public', table: 'products' },
                async () => {
                    console.log('🔄 Товары обновлены в БД');
                    await loadProductsFromSupabase();
                    displayProducts();
                    if (isAdmin) updateAdminPanel();
                }
            )
            .subscribe();
        
        console.log('✅ Подписка на изменения активна');
    } catch (error) {
        console.error('Ошибка подписки:', error);
    }
}

async function uploadImageToSupabase(file, productId, imageIndex) {
    try {
        await waitForSupabase();
        
        const timestamp = Date.now();
        const fileExt = file.name.split('.').pop();
        const fileName = `${productId}_${imageIndex}_${timestamp}.${fileExt}`;
        const filePath = `products/${fileName}`;
        
        const { error } = await window.supabase.storage
            .from('product-images')
            .upload(filePath, file, { cacheControl: '3600', upsert: false });
        
        if (error) throw error;
        
        const { data: urlData } = window.supabase.storage
            .from('product-images')
            .getPublicUrl(filePath);
        
        console.log(`✅ Изображение ${imageIndex} загружено`);
        return urlData.publicUrl;
    } catch (error) {
        console.error(`❌ Ошибка загрузки изображения:`, error);
        throw error;
    }
}

async function saveOrderToSupabase(orderData) {
    try {
        await waitForSupabase();
        await window.supabase.from('orders').insert([orderData]);
        console.log('✅ Заказ сохранен в БД');
    } catch (error) {
        console.error('❌ Ошибка сохранения заказа:', error);
        throw error;
    }
}

async function loadOrdersFromSupabase() {
    try {
        await waitForSupabase();
        
        const { data, error } = await window.supabase
            .from('orders')
            .select('*')
            .order('created_at', { ascending: false });
        
        if (error) throw error;
        salesData = data || [];
        console.log('✅ Заказы загружены:', salesData.length);
    } catch (error) {
        console.error('❌ Ошибка загрузки заказов:', error);
        salesData = [];
    }
}

// ============================================================
// ГЛОБАЛЬНЫЕ ФУНКЦИИ ДЛЯ ГАЛЕРЕИ
// ============================================================

window.navigateGallery = function(cardId, direction) {
    const card = document.getElementById(cardId);
    if (!card) return;
    
    const imagesContainer = card.querySelector('.product-images');
    const dots = card.querySelectorAll('.gallery-dot');
    
    let currentIndex = parseInt(imagesContainer.getAttribute('data-current-index'));
    const totalImages = dots.length;
    
    if (direction === 'prev') {
        currentIndex = (currentIndex - 1 + totalImages) % totalImages;
    } else {
        currentIndex = (currentIndex + 1) % totalImages;
    }
    
    imagesContainer.style.transform = `translateX(-${currentIndex * 100}%)`;
    imagesContainer.setAttribute('data-current-index', currentIndex);
    
    dots.forEach((dot, index) => {
        dot.classList.toggle('active', index === currentIndex);
    });
};

window.setGalleryIndex = function(cardId, index) {
    const card = document.getElementById(cardId);
    if (!card) return;
    
    const imagesContainer = card.querySelector('.product-images');
    const dots = card.querySelectorAll('.gallery-dot');
    
    imagesContainer.style.transform = `translateX(-${index * 100}%)`;
    imagesContainer.setAttribute('data-current-index', index);
    
    dots.forEach((dot, i) => {
        dot.classList.toggle('active', i === index);
    });
};

window.deleteProductAdmin = async function(productId, category) {
    if (!confirm('Вы уверены, что хотите удалить этот товар?')) return;
    
    try {
        console.log('🗑️ Удаление товара:', productId, category);
        
        showNotification('⏳ Удаление товара...');
        
        await waitForSupabase();
        const { error } = await window.supabase
            .from('products')
            .delete()
            .eq('product_id', productId)
            .eq('category', category);
        
        if (error) {
            console.error('Ошибка Supabase:', error);
            throw error;
        }
        
        console.log('✅ Товар удален из базы данных');
        
        if (category === 'jeans') {
            products.jeans = products.jeans.filter(p => p.id !== productId);
        } else {
            products.zipHoodie = products.zipHoodie.filter(p => p.id !== productId);
        }
        
        showNotification('✅ Товар удален! Перезагрузка...');
        
        setTimeout(() => {
            window.location.reload();
        }, 1000);
        
    } catch (error) {
        console.error('❌ Ошибка удаления:', error);
        alert('Ошибка удаления товара: ' + error.message);
    }
};

// ============================================================
// СОЗДАНИЕ КАРТОЧЕК ДЛЯ ГАЛЕРЕИ
// ============================================================

function createProductCard(product, category) {
    const placeholder = createPlaceholder(product.name);
    const uniqueId = `product-${product.id}-${category}-${Date.now()}`;
    
    return `
        <div class="product-card" id="${uniqueId}">
            <div class="product-gallery">
                <div class="product-images" data-current-index="0">
                    ${product.images.map((img) => `
                        <img src="${img}" alt="${product.name}" class="product-image" onerror="this.src='${placeholder}'">
                    `).join('')}
                </div>
                
                <button class="gallery-nav prev" onclick="event.stopPropagation(); navigateGallery('${uniqueId}', 'prev')">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <polyline points="15 18 9 12 15 6"></polyline>
                    </svg>
                </button>
                
                <button class="gallery-nav next" onclick="event.stopPropagation(); navigateGallery('${uniqueId}', 'next')">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <polyline points="9 18 15 12 9 6"></polyline>
                    </svg>
                </button>
                
                <div class="gallery-dots">
                    ${product.images.map((_, index) => `
                        <div class="gallery-dot ${index === 0 ? 'active' : ''}" onclick="event.stopPropagation(); setGalleryIndex('${uniqueId}', ${index})"></div>
                    `).join('')}
                </div>
            </div>
            
            <div class="product-card-info">
                <p class="product-name">${product.name}</p>
                <p class="product-card-price">${product.price}₽</p>
            </div>
        </div>
    `;
}

function displayProducts() {
    console.log('🎨 Отображение товаров');
    console.log('Jeans:', products.jeans.length, 'товаров');
    console.log('Zip-Hoodie:', products.zipHoodie.length, 'товаров');
    
    const jeansGrid = document.getElementById('jeansGrid');
    const zipHoodieGrid = document.getElementById('zipHoodieGrid');
    
    if (jeansGrid) {
        jeansGrid.innerHTML = products.jeans.length > 0
            ? products.jeans.map(product => createProductCard(product, 'jeans')).join('')
            : '<p style="color: var(--gray-text); text-align: center; grid-column: 1/-1;">Товары скоро появятся</p>';
    }
    
    if (zipHoodieGrid) {
        zipHoodieGrid.innerHTML = products.zipHoodie.length > 0
            ? products.zipHoodie.map(product => createProductCard(product, 'zip-hoodie')).join('')
            : '<p style="color: var(--gray-text); text-align: center; grid-column: 1/-1;">Товары скоро появятся</p>';
    }
    
    console.log('✅ Товары отображены');
}

// ============================================================
// ПОИСК
// ============================================================

function searchProducts(query) {
    const searchResults = document.getElementById('searchResults');
    if (!searchResults) return;
    
    if (query.trim() === '') {
        searchResults.innerHTML = '';
        return;
    }
    
    const allProducts = [
        ...products.jeans.map(p => ({ ...p, category: 'jeans' })),
        ...products.zipHoodie.map(p => ({ ...p, category: 'zip-hoodie' }))
    ];
    
    const results = allProducts.filter(p => 
        p.name.toLowerCase().includes(query.toLowerCase())
    );
    
    searchResults.innerHTML = results.length === 0
        ? '<p style="color: var(--gray-text); text-align: center; margin-top: 20px;">Ничего не найдено</p>'
        : results.map(product => `
            <div class="search-result-item">
                <img src="${product.images[0]}" alt="${product.name}" class="search-result-image">
                <div class="search-result-info">
                    <p class="search-result-name">${product.name}</p>
                    <p class="search-result-price">${product.price}₽</p>
                </div>
            </div>
        `).join('');
}

// ============================================================
// ОФОРМЛЕНИЕ ЗАКАЗА
// ============================================================

function openOrderModal() {
    console.log('📝 Открытие модала заказа');
    const modal = document.getElementById('orderModal');
    if (modal) {
        modal.classList.add('active');
    }
}

function closeOrderModal() {
    const modal = document.getElementById('orderModal');
    if (modal) {
        modal.classList.remove('active');
    }
}

async function processOrder(e) {
    e.preventDefault();
    
    const formData = new FormData(e.target);
    const orderData = {
        fullName: formData.get('fullName'),
        telegram: formData.get('telegram'),
        phone: formData.get('phone'),
        productType: formData.get('productType'),
        color: formData.get('color'),
        height: formData.get('height'),
        weight: formData.get('weight'),
        waist: formData.get('waist'),
        additionalInfo: formData.get('additionalInfo') || 'Не указано',
        created_at: new Date().toISOString()
    };
    
    console.log('📝 Данные заказа:', orderData);
    
    try {
        showNotification('⏳ Отправка заказа...');
        
        // Сохраняем заказ в базу данных
        await saveOrderToSupabase(orderData);
        
        // Формируем сообщение для Telegram
        const telegramMessage = `
🛍️ НОВЫЙ ЗАКАЗ FLEEXSTORE

👤 Клиент: ${orderData.fullName}
📱 Telegram: ${orderData.telegram}
📞 Телефон: ${orderData.phone}

🛒 Товар: ${orderData.productType}
🎨 Цвет: ${orderData.color}

📏 Замеры:
• Рост: ${orderData.height} см
• Вес: ${orderData.weight} кг
• Полупояс: ${orderData.waist} см

💬 Доп. информация:
${orderData.additionalInfo}
        `.trim();
        
        // Отправляем в Telegram бот
        const botToken = '7894346355:AAEgVxEI1iI0YlNFXpb66ISWQ2aIsMWW4l8';
        const chatId = '6941059270';
        
        await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                chat_id: chatId,
                text: telegramMessage
            })
        });
        
        console.log('✅ Заказ отправлен в Telegram');
        
        // Формируем ссылку для открытия чата с пользователем
        const telegramUsername = orderData.telegram.replace('@', '');
        const telegramLink = `https://t.me/${telegramUsername}`;
        
        showNotification('✅ Заказ оформлен! Переход в Telegram...');
        
        // Закрываем модал
        closeOrderModal();
        e.target.reset();
        
        // Перенаправляем в Telegram через 1.5 секунды
        setTimeout(() => {
            window.open(telegramLink, '_blank');
        }, 1500);
        
    } catch (error) {
        console.error('❌ Ошибка:', error);
        showNotification('❌ Ошибка оформления заказа');
    }
}

// ============================================================
// АДМИН ПАНЕЛЬ
// ============================================================

async function openAdminPanel() {
    const password = prompt('Введите пароль администратора:');
    if (!password) return;
    
    const hash = await hashPassword(password);
    
    if (hash === ADMIN_PASSWORD_HASH) {
        isAdmin = true;
        showNotification('✅ Вход выполнен');
        document.getElementById('adminPanel')?.classList.add('active');
        await loadOrdersFromSupabase();
        updateAdminPanel();
    } else {
        showNotification('❌ Неверный пароль');
    }
}

function openProductAddModal() {
    document.getElementById('productAddModal')?.classList.add('active');
}

function closeProductAddModal() {
    document.getElementById('productAddModal')?.classList.remove('active');
    document.getElementById('addProductForm')?.reset();
}

async function addNewProduct(e) {
    e.preventDefault();
    
    try {
        const formData = new FormData(e.target);
        const name = formData.get('productName');
        const price = parseInt(formData.get('productPrice'));
        const category = formData.get('productCategory');
        
        const image1 = formData.get('productImage1');
        const image2 = formData.get('productImage2');
        const image3 = formData.get('productImage3');
        
        if (!image1 || !image2 || !image3) throw new Error('Загрузите все 3 изображения!');
        
        const productId = Date.now();
        
        showNotification('⏳ Загрузка изображений...');
        
        const url1 = await uploadImageToSupabase(image1, productId, 1);
        const url2 = await uploadImageToSupabase(image2, productId, 2);
        const url3 = await uploadImageToSupabase(image3, productId, 3);
        
        const newProduct = {
            id: productId,
            name: name,
            price: price,
            category: category,
            images: [url1, url2, url3]
        };
        
        console.log('➕ Добавление нового товара:', newProduct);
        
        if (category === 'jeans') {
            products.jeans.push(newProduct);
        } else {
            products.zipHoodie.push(newProduct);
        }
        
        await saveProductsToSupabase();
        displayProducts();
        updateAdminPanel();
        closeProductAddModal();
        
        showNotification('✅ Товар добавлен!');
        
    } catch (error) {
        console.error('❌ Ошибка:', error);
        alert('Ошибка: ' + error.message);
    }
}

function updateAdminPanel() {
    const salesStats = document.getElementById('salesStats');
    if (salesStats) {
        salesStats.innerHTML = `
            <p style="font-size: 18px; margin-bottom: 15px;">Всего заказов: <strong>${salesData.length}</strong></p>
            <div style="max-height: 400px; overflow-y: auto; margin-top: 20px;">
                ${salesData.map(order => `
                    <div style="background: var(--black); padding: 20px; border-radius: 12px; margin-bottom: 15px; border: 1px solid var(--border-color);">
                        <p><strong>Клиент:</strong> ${order.fullName}</p>
                        <p><strong>Telegram:</strong> ${order.telegram}</p>
                        <p><strong>Телефон:</strong> ${order.phone}</p>
                        <p><strong>Товар:</strong> ${order.productType}</p>
                        <p><strong>Цвет:</strong> ${order.color}</p>
                        <p><strong>Замеры:</strong> Рост ${order.height}см, Вес ${order.weight}кг, Полупояс ${order.waist}см</p>
                        <p style="font-size: 12px; color: var(--gray-text); margin-top: 10px;">${new Date(order.created_at).toLocaleString('ru-RU')}</p>
                    </div>
                `).join('')}
            </div>
        `;
    }
    
    const productsContainer = document.getElementById('adminProductsList');
    if (!productsContainer) return;
    
    const allProducts = [
        ...products.jeans.map(p => ({ ...p, categoryName: 'Jeans' })),
        ...products.zipHoodie.map(p => ({ ...p, categoryName: 'Zip-Hoodie' }))
    ];
    
    productsContainer.innerHTML = `
        <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 20px; margin-top: 20px;">
            ${allProducts.map(product => `
                <div style="background: var(--black); border-radius: 12px; overflow: hidden; border: 1px solid var(--border-color);">
                    <img src="${product.images[0]}" alt="${product.name}" style="width: 100%; height: 200px; object-fit: cover;">
                    <div style="padding: 15px;">
                        <p style="font-weight: 600; margin-bottom: 5px;">${product.name}</p>
                        <p style="color: var(--gray-text); font-size: 12px; margin-bottom: 5px;">${product.categoryName}</p>
                        <p style="color: var(--primary-red); font-size: 20px; margin-bottom: 10px;">${product.price}₽</p>
                        <button class="admin-delete-btn" onclick="deleteProductAdmin(${product.id}, '${product.category}')" style="width: 100%; padding: 8px; background: var(--primary-red); border: none; border-radius: 6px; color: white; cursor: pointer; font-weight: 600; transition: all 0.3s ease;">Удалить</button>
                    </div>
                </div>
            `).join('')}
        </div>
    `;
}

// ============================================================
// ИНИЦИАЛИЗАЦИЯ
// ============================================================

async function init() {
    console.log('🚀 Инициализация FLEEXSTORE...');
    
    try {
        await loadProductsFromSupabase();
        console.log('📦 Товары загружены из БД');
        
        displayProducts();
        await subscribeToProducts();
        
        console.log('✅ Приложение готово к работе!');
        
    } catch (error) {
        console.error('❌ Ошибка инициализации:', error);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    console.log('📄 DOM загружен');
    
    // Модалы
    const searchBtn = document.getElementById('searchBtn');
    const closeSearch = document.getElementById('closeSearch');
    const closeOrder = document.getElementById('closeOrder');
    
    if (searchBtn) searchBtn.addEventListener('click', () => document.getElementById('searchModal')?.classList.add('active'));
    if (closeSearch) closeSearch.addEventListener('click', () => document.getElementById('searchModal')?.classList.remove('active'));
    if (closeOrder) closeOrder.addEventListener('click', closeOrderModal);
    
    // Кнопка "Заказать"
    const mainOrderBtn = document.getElementById('mainOrderBtn');
    if (mainOrderBtn) {
        mainOrderBtn.addEventListener('click', openOrderModal);
        console.log('✅ Кнопка "Заказать" подключена');
    }
    
    // Поиск
    const searchInput = document.getElementById('searchInput');
    if (searchInput) searchInput.addEventListener('input', (e) => searchProducts(e.target.value));
    
    // Форма заказа
    const orderForm = document.getElementById('orderForm');
    if (orderForm) {
        orderForm.addEventListener('submit', processOrder);
        console.log('✅ Форма заказа подключена');
    }
    
    // Админ
    const adminLoginBtn = document.getElementById('adminLoginBtn');
    const closeAdmin = document.getElementById('closeAdmin');
    const addProductBtn = document.getElementById('addProductBtn');
    const closeProductAdd = document.getElementById('closeProductAdd');
    const addProductForm = document.getElementById('addProductForm');
    
    if (adminLoginBtn) adminLoginBtn.addEventListener('click', openAdminPanel);
    if (closeAdmin) closeAdmin.addEventListener('click', () => document.getElementById('adminPanel')?.classList.remove('active'));
    if (addProductBtn) addProductBtn.addEventListener('click', openProductAddModal);
    if (closeProductAdd) closeProductAdd.addEventListener('click', closeProductAddModal);
    if (addProductForm) addProductForm.addEventListener('submit', addNewProduct);
    
    // Закрытие по клику вне модала
    document.querySelectorAll('.search-modal, .order-modal, .product-add-modal, .admin-panel').forEach(modal => {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) modal.classList.remove('active');
        });
    });
    
    // Запускаем инициализацию
    init();
});

function showNotification(message) {
    const notification = document.createElement('div');
    notification.textContent = message;
    notification.style.cssText = `
        position: fixed;
        top: 100px;
        right: 20px;
        background: var(--primary-red);
        color: white;
        padding: 15px 25px;
        border-radius: 12px;
        z-index: 10000;
        font-weight: 600;
        box-shadow: 0 10px 30px rgba(139, 0, 0, 0.5);
        animation: slideIn 0.3s ease;
    `;
    
    document.body.appendChild(notification);
    setTimeout(() => {
        notification.style.animation = 'slideOut 0.3s ease';
        setTimeout(() => notification.remove(), 300);
    }, 3000);
}

const style = document.createElement('style');
style.textContent = `
    @keyframes slideIn {
        from { transform: translateX(100%); opacity: 0; }
        to { transform: translateX(0); opacity: 1; }
    }
    @keyframes slideOut {
        from { transform: translateX(0); opacity: 1; }
        to { transform: translateX(100%); opacity: 0; }
    }
    .admin-delete-btn:hover {
        background: var(--blood-red) !important;
        transform: translateY(-2px);
        box-shadow: 0 5px 15px rgba(139, 0, 0, 0.4);
    }
`;
document.head.appendChild(style);

console.log('✅ FLEEXSTORE скрипт загружен (версия без корзины, с формой заказа)');
