import React, { useState, useEffect } from 'react';

const API_BASE = 'http://localhost/trendtopia-backend/wp-json/trendtopia/v1';

export default function AdminDashboard({ onBackToStore }) {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [newCatName, setNewCatName] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [reorderingCats, setReorderingCats] = useState(false);
  const [sortBy, setSortBy] = useState('stock-first');

  const fetchData = async () => {
    try {
      setLoading(true);
      const [prodRes, catRes] = await Promise.all([
        fetch(`${API_BASE}/products`),
        fetch(`${API_BASE}/admin/categories`)
      ]);

      const prodData = await prodRes.json();
      const catData = await catRes.json();

      const loadedProducts = Array.isArray(prodData) ? prodData : [];
      setProducts(loadedProducts);

      const fetchedCats = Array.isArray(catData) ? catData : [];
      const prodCats = loadedProducts.flatMap(p => p.categories || []);
      
      const missingCats = prodCats.filter(c => !fetchedCats.includes(c));
      const combinedCategories = Array.from(new Set([...fetchedCats, ...missingCats])).filter(Boolean);

      setCategories(combinedCategories);
    } catch (err) {
      console.error("Failed to fetch admin inventory:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handlePriceUpdate = async (id, currentPrice) => {
    const input = prompt("Enter new retail selling price (BDT):", currentPrice);
    if (input === null || input.trim() === '') return;
    
    const price = parseFloat(input);
    if (isNaN(price)) {
      alert("Please enter a valid numeric amount.");
      return;
    }

    setSavingId(id);
    try {
      const res = await fetch(`${API_BASE}/admin/update-price`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, price })
      });
      const data = await res.json();
      if (data.success) {
        setProducts(prev => prev.map(p => p.id === id ? { ...p, price: data.price } : p));
      } else {
        alert("Failed to update price.");
      }
    } catch (err) {
      console.error(err);
      alert("Network error updating price.");
    } finally {
      setSavingId(null);
    }
  };

  const handleToggleCategory = async (productId, currentCategories, categoryToToggle) => {
    const categoriesArray = Array.isArray(currentCategories) ? currentCategories : [];
    let updatedCategories;
    
    if (categoriesArray.includes(categoryToToggle)) {
      updatedCategories = categoriesArray.filter(c => c !== categoryToToggle);
    } else {
      updatedCategories = [...categoriesArray, categoryToToggle];
    }

    setSavingId(productId);
    try {
      const res = await fetch(`${API_BASE}/admin/update-category`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: productId, categories: updatedCategories })
      });
      const data = await res.json();
      if (data.success) {
        setProducts(prev => prev.map(p => 
          p.id === productId ? { ...p, categories: data.categories } : p
        ));
      } else {
        alert("Failed to update categories.");
      }
    } catch (err) {
      console.error("Failed to update category terms:", err);
      alert("Network error updating category.");
    } finally {
      setSavingId(null);
    }
  };

  const handleCreateCategory = async (e) => {
    e.preventDefault();
    const catToAdd = newCatName.trim();
    if (!catToAdd) return;

    try {
      const res = await fetch(`${API_BASE}/admin/create-category`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: catToAdd })
      });
      const data = await res.json();

      if (data.success) {
        if (!categories.includes(catToAdd)) {
          setCategories(prev => [...prev, catToAdd]);
        }
        setNewCatName('');
        alert(`Category "${catToAdd}" created successfully!`);
      } else {
        alert(data.message || "Failed to create category.");
      }
    } catch (err) {
      console.error(err);
      alert("Network error creating category.");
    }
  };

  const handleDeleteCategory = async (catName) => {
    if (!catName || catName === 'সব') return;

    if (!window.confirm(`Are you sure you want to delete the category "${catName}"?`)) {
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/admin/delete-category`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: catName })
      });
      const data = await res.json();

      if (data.success) {
        setCategories(prev => prev.filter(c => c !== catName));
        setProducts(prev => prev.map(p => ({
          ...p,
          categories: (p.categories || []).filter(c => c !== catName)
        })));
        alert(`Category "${catName}" deleted successfully.`);
      } else {
        alert(data.message || "Failed to delete category.");
      }
    } catch (err) {
      console.error(err);
      alert("Network error while deleting category.");
    }
  };

  // Move Category Left/Right
  const moveCategory = (catName, direction) => {
    const customCats = categories.filter(c => c !== 'সব');
    const index = customCats.indexOf(catName);
    if (index === -1) return;

    const newIndex = direction === 'left' ? index - 1 : index + 1;
    if (newIndex < 0 || newIndex >= customCats.length) return;

    const updated = [...customCats];
    const [movedCat] = updated.splice(index, 1);
    updated.splice(newIndex, 0, movedCat);

    setCategories(['সব', ...updated]);
  };

  // Save Rearranged Category Order to Database
  const handleSaveCategoryOrder = async () => {
    const customCats = categories.filter(c => c !== 'সব');
    setReorderingCats(true);
    try {
      const res = await fetch(`${API_BASE}/admin/update-category-order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ categories: customCats })
      });
      const data = await res.json();
      if (data.success) {
        alert("Category display order saved to database!");
        fetchData();
      } else {
        alert("Failed to save category order.");
      }
    } catch (err) {
      console.error(err);
      alert("Error saving category order.");
    } finally {
      setReorderingCats(false);
    }
  };

  // Two-Tier Sorting (In-Stock First + Natural Alphanumeric Model Sorting)
  const sortedProducts = [...products].sort((a, b) => {
    const stockA = Number(a.stock) || 0;
    const stockB = Number(b.stock) || 0;
    const nameA = a.name || '';
    const nameB = b.name || '';

    if (sortBy === 'stock-first') {
      if (stockA > 0 && stockB <= 0) return -1;
      if (stockA <= 0 && stockB > 0) return 1;
      return nameA.localeCompare(nameB, undefined, { numeric: true, sensitivity: 'base' });
    } else if (sortBy === 'natural-asc') {
      return nameA.localeCompare(nameB, undefined, { numeric: true, sensitivity: 'base' });
    } else if (sortBy === 'price-low') {
      return (Number(a.price) || 0) - (Number(b.price) || 0);
    }
    return 0;
  });

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 pb-24 font-sans">
      {/* Header */}
      <div className="max-w-6xl mx-auto flex justify-between items-center bg-slate-900 p-4 rounded-2xl border border-slate-800 mb-6 shadow-lg">
        <div>
          <h1 className="text-lg font-black text-pink-500">
            TrendTopia <span className="text-white text-xs font-normal">Admin Dashboard</span>
          </h1>
          <p className="text-[11px] text-slate-400">Visually manage prices, stock, and category arrangements.</p>
        </div>
        <button 
          onClick={onBackToStore}
          className="bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold px-4 py-2 rounded-xl border border-slate-700 transition"
        >
          ← Back to Storefront
        </button>
      </div>

      {/* Category Management Bar with Rearrange Controls */}
      <div className="max-w-6xl mx-auto bg-slate-900 p-4 rounded-2xl border border-slate-800 mb-6 flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
          <span className="text-xs font-bold text-slate-300">Create New Stencil Category:</span>
          <form onSubmit={handleCreateCategory} className="flex gap-2 w-full sm:w-auto flex-grow max-w-md">
            <input 
              type="text" 
              placeholder="e.g., Bridal Design, Kids, Eid Special..."
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 flex-grow focus:outline-none focus:border-pink-500"
            />
            <button 
              type="submit" 
              className="bg-pink-600 hover:bg-pink-500 text-white font-bold text-xs px-4 py-2 rounded-xl transition shrink-0"
            >
              + Add Category
            </button>
          </form>
        </div>

        {/* Existing Categories List with Move & Delete */}
        <div className="pt-3 border-t border-slate-800 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400 font-semibold">
              Category Order (Use ← / → to rearrange):
            </span>
            <button
              onClick={handleSaveCategoryOrder}
              disabled={reorderingCats}
              className="bg-pink-600/20 hover:bg-pink-600 border border-pink-500/40 text-pink-300 hover:text-white text-[11px] font-bold px-3 py-1 rounded-xl transition"
            >
              {reorderingCats ? 'Saving...' : '💾 Save Category Order'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {categories.filter(c => c !== 'সব').map((cat, idx, arr) => (
              <span key={cat} className="text-xs bg-slate-950 border border-slate-800 text-slate-200 px-3 py-1 rounded-full flex items-center gap-2 font-medium shadow-sm">
                <button
                  disabled={idx === 0}
                  onClick={() => moveCategory(cat, 'left')}
                  className="text-slate-500 hover:text-slate-200 disabled:opacity-20 font-black text-xs"
                >
                  ←
                </button>
                <span>{cat}</span>
                <button
                  disabled={idx === arr.length - 1}
                  onClick={() => moveCategory(cat, 'right')}
                  className="text-slate-500 hover:text-slate-200 disabled:opacity-20 font-black text-xs"
                >
                  →
                </button>
                <button 
                  onClick={() => handleDeleteCategory(cat)}
                  className="text-rose-400 hover:text-rose-200 font-black text-xs border-l border-slate-800 pl-1.5 ml-1"
                  title={`Delete ${cat}`}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Control Bar: Sorting Options */}
      <div className="max-w-6xl mx-auto mb-6 flex flex-col sm:flex-row items-center justify-between gap-3 bg-slate-900/60 p-3 rounded-2xl border border-slate-800/80">
        <div className="flex items-center gap-2 text-xs text-slate-300 font-semibold pl-2">
          <span>📦 Total Stencils:</span>
          <span className="bg-pink-600/20 text-pink-400 border border-pink-500/30 px-2 py-0.5 rounded-full font-black">
            {products.length}
          </span>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <span className="text-xs text-slate-400 font-bold">Sort By:</span>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-pink-500 font-semibold"
          >
            <option value="stock-first">In-Stock First (A1, A2...)</option>
            <option value="natural-asc">Model Code Only (A1, A2, A10...)</option>
            <option value="price-low">Price: Low to High (৳)</option>
          </select>
        </div>
      </div>

      {/* Grid */}
      <div className="max-w-6xl mx-auto">
        {loading ? (
          <div className="text-center py-20 text-slate-500 text-xs">Loading admin inventory...</div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
            {sortedProducts.map(product => {
              const assignedCategories = Array.isArray(product.categories) ? product.categories : [];
              const isOutOfStock = (Number(product.stock) || 0) <= 0;

              return (
                <div key={product.id} className={`bg-slate-900 rounded-2xl border ${isOutOfStock ? 'border-rose-950/60 opacity-75' : 'border-slate-800'} overflow-hidden flex flex-col shadow-md`}>
                  <div className="bg-slate-950 h-40 w-full relative overflow-hidden flex items-center justify-center">
                    {product.image ? (
                      <img src={product.image} alt={product.name} className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-xs text-slate-700 font-bold">No Image</span>
                    )}
                    <span className={`absolute top-2 right-2 text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                      isOutOfStock ? 'bg-rose-950 border-rose-800 text-rose-300' : 'bg-slate-900/90 border-slate-700 text-slate-300'
                    }`}>
                      {isOutOfStock ? 'Out of stock' : `Stock: ${product.stock}`}
                    </span>
                  </div>

                  <div className="p-3 flex flex-col flex-grow justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-slate-100">{product.name}</h3>
                      <div className="flex items-center justify-between mt-1">
                        <span className="text-xs font-extrabold text-pink-400">৳{product.price}</span>
                        <button 
                          disabled={savingId === product.id}
                          onClick={() => handlePriceUpdate(product.id, product.price)}
                          className="text-[10px] bg-slate-800 hover:bg-slate-700 text-slate-300 px-2 py-1 rounded border border-slate-700 transition"
                        >
                          {savingId === product.id ? 'Saving...' : 'Edit Price ✏️'}
                        </button>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-800">
                      <label className="text-[10px] text-slate-400 block mb-1.5 font-bold">Assign Categories:</label>
                      <div className="flex flex-wrap gap-1">
                        {categories.map(cat => {
                          const isSelected = assignedCategories.includes(cat);
                          return (
                            <button
                              key={cat}
                              disabled={savingId === product.id}
                              onClick={() => handleToggleCategory(product.id, assignedCategories, cat)}
                              className={`text-[10px] px-2 py-0.5 rounded-full border transition-all font-semibold ${
                                isSelected 
                                  ? 'bg-pink-600 border-pink-500 text-white shadow-sm shadow-pink-900/50' 
                                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                              }`}
                            >
                              {isSelected ? '✓ ' : '+ '}{cat}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}