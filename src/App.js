import React, { useState, useEffect } from 'react';
import { Turnstile } from '@marsidev/react-turnstile';
import { supabase } from './supabaseClient';
import './App.css';

function App() {
  const [productName, setProductName] = useState('');
  const [price, setPrice] = useState('');
  const [city, setCity] = useState('');
  const [storeName, setStoreName] = useState('');
  const [category, setCategory] = useState('');
  const [turnstileToken, setTurnstileToken] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [activeTab, setActiveTab] = useState('submit');
  const [totalPrices, setTotalPrices] = useState(0);
  const [totalCities, setTotalCities] = useState(0);
  const [userVerifications, setUserVerifications] = useState({});

  // Get or create anonymous user ID
  const getUserId = () => {
    let userId = localStorage.getItem('userId');
    if (!userId) {
      userId = 'user_' + Math.random().toString(36).substr(2, 9);
      localStorage.setItem('userId', userId);
    }
    return userId;
  };

  // Load user's past verifications
  const loadUserVerifications = async () => {
    const userId = getUserId();
    const { data } = await supabase
      .from('store_trust')
      .select('store_name, city')
      .eq('verified_by_user_id', userId);
    
    if (data) {
      const verified = {};
      data.forEach(v => {
        verified[`${v.store_name}|${v.city}`] = true;
      });
      setUserVerifications(verified);
    }
  };

  // Verify a store (community verification)
  const verifyStore = async (storeName, storeCity, priceId) => {
    const userId = getUserId();
    const key = `${storeName}|${storeCity}`;
    
    if (userVerifications[key]) {
      alert('You already verified this store!');
      return;
    }

    // Add verification
    const { error } = await supabase
      .from('store_trust')
      .insert([{
        store_name: storeName,
        city: storeCity,
        verified_by_user_id: userId
      }]);

    if (error) {
      alert('Error verifying: ' + error.message);
    } else {
      alert(`✓ Thanks for verifying ${storeName}! This helps the community.`);
      setUserVerifications({ ...userVerifications, [key]: true });
      
      // Refresh search results to show updated trust score
      if (searchTerm) handleSearch();
    }
  };

  // Report fake price
  const reportPrice = async (priceId, storeName) => {
    const reason = prompt('Why are you reporting this price? (e.g., "Too low", "Store doesn\'t exist")');
    if (!reason) return;

    const userId = getUserId();
    const { error } = await supabase
      .from('price_flags')
      .insert([{
        price_id: priceId,
        flagged_by_user_id: userId,
        reason: reason
      }]);

    if (error) {
      alert('Error reporting: ' + error.message);
    } else {
      alert(`Thank you for reporting. Our community will review ${storeName}.`);
    }
  };

  // Get trust badge and score
  const getTrustInfo = (storeName, city, verificationCount) => {
    if (!verificationCount || verificationCount === 0) {
      return { badge: 'New Store', color: '#94a3b8', level: 'unverified' };
    } else if (verificationCount >= 10) {
      return { badge: 'Highly Trusted', color: '#f59e0b', level: 'highly-trusted' };
    } else if (verificationCount >= 5) {
      return { badge: 'Community Trusted', color: '#059669', level: 'trusted' };
    } else if (verificationCount >= 2) {
      return { badge: 'Getting Verified', color: '#3b82f6', level: 'getting-trusted' };
    } else {
      return { badge: 'Needs Verification', color: '#ef4444', level: 'needs-verification' };
    }
  };

  // Load stats
  const loadStats = async () => {
    const { data: prices } = await supabase
      .from('prices')
      .select('city', { count: 'exact' });
    
    if (prices) {
      setTotalPrices(prices.length);
      const uniqueCities = [...new Set(prices.map(p => p.city))];
      setTotalCities(uniqueCities.length);
    }
  };

  // Submit price
  const handleSubmit = async (e) => {
    e.preventDefault();
    
    if (!turnstileToken) {
      alert('Please verify you are human');
      return;
    }

    if (!productName || !price || !city || !storeName) {
      alert('Please fill in product name, price, city, and store name');
      return;
    }

    setSubmitting(true);

    // Check for duplicate
    const { data: duplicates } = await supabase
      .from('prices')
      .select('id')
      .eq('product_name', productName)
      .eq('city', city)
      .eq('store_name', storeName)
      .gte('created_at', new Date(Date.now() - 3600000).toISOString());

    if (duplicates && duplicates.length > 0) {
      alert('This price was already submitted recently!');
      setSubmitting(false);
      return;
    }

    // Insert new price
    const { error } = await supabase
      .from('prices')
      .insert([{
        product_name: productName,
        price: parseFloat(price),
        city: city,
        store_name: storeName,
        category: category || null,
        user_id: getUserId(),
        verified_count: 1
      }]);

    if (error) {
      alert('Error submitting: ' + error.message);
    } else {
      alert('✓ Price added! Help the community by verifying stores you trust.');
      setProductName('');
      setPrice('');
      setCity('');
      setStoreName('');
      setCategory('');
      setTurnstileToken(null);
      loadStats();
    }
    
    setSubmitting(false);
  };

  // Search prices
  const handleSearch = async () => {
    if (!searchTerm) return;

    // Get prices
    const { data: pricesData, error: pricesError } = await supabase
      .from('prices')
      .select('*')
      .ilike('product_name', `%${searchTerm}%`)
      .order('price', { ascending: true })
      .limit(50);

    if (pricesError) {
      alert('Search error: ' + pricesError.message);
      return;
    }

    // Get trust scores for stores
    const { data: trustData } = await supabase
      .from('store_ratings')
      .select('*');

    const trustMap = {};
    if (trustData) {
      trustData.forEach(t => {
        trustMap[`${t.store_name}|${t.city}`] = t.verification_count || 0;
      });
    }

    // Combine data
    const enrichedResults = pricesData.map(price => ({
      ...price,
      trustScore: trustMap[`${price.store_name}|${price.city}`] || 0
    }));

    // Group by city
    const grouped = {};
    enrichedResults.forEach(item => {
      if (!grouped[item.city]) grouped[item.city] = [];
      grouped[item.city].push(item);
    });
    
    // Sort by price within each city
    Object.keys(grouped).forEach(city => {
      grouped[city].sort((a, b) => a.price - b.price);
    });
    
    setSearchResults(grouped);
  };

  // Load leaderboard
  const loadLeaderboard = async () => {
    const { data } = await supabase
      .from('prices')
      .select('user_id')
      .limit(100);

    if (data) {
      const counts = {};
      data.forEach(item => {
        counts[item.user_id] = (counts[item.user_id] || 0) + 1;
      });
      
      const sorted = Object.entries(counts)
        .map(([user_id, count]) => ({ user_id, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 10);
      
      setLeaderboard(sorted);
    }
  };

  useEffect(() => {
    loadStats();
    loadUserVerifications();
    if (activeTab === 'leaderboard') {
      loadLeaderboard();
    }
  }, [activeTab]);

  const pakistaniCities = [
    'Karachi', 'Lahore', 'Islamabad', 'Rawalpindi', 'Faisalabad', 
    'Multan', 'Gujranwala', 'Peshawar', 'Quetta', 'Sialkot', 
    'Hyderabad', 'Abbottabad', 'Bahawalpur', 'Sargodha'
  ];

  const categories = [
    'Groceries', 'Vegetables & Fruits', 'Meat & Poultry', 
    'Dairy & Eggs', 'Beverages', 'Snacks & Packaged Foods',
    'Household Essentials', 'Electronics', 'Clothing', 'Other'
  ];

  return (
    <div className="app">
      <header className="header">
        <h1>🇵🇰 <span>Pakistan Price Tracker</span></h1>
        <p className="tagline">Find the best prices - Pakistan's crowd-sourced price comparison tool</p>
        
        <div className="stats">
          <div className="stat-item">
            <div className="stat-number">{totalPrices}+</div>
            <div className="stat-label">Price Reports</div>
          </div>
          <div className="stat-item">
            <div className="stat-number">{totalCities}</div>
            <div className="stat-label">Cities Covered</div>
          </div>
          <div className="stat-item">
            <div className="stat-number">Community</div>
            <div className="stat-label">Verified</div>
          </div>
        </div>
      </header>

      <div className="tabs">
        <button onClick={() => setActiveTab('submit')} className={activeTab === 'submit' ? 'active' : ''}>
          Submit Price
        </button>
        <button onClick={() => setActiveTab('search')} className={activeTab === 'search' ? 'active' : ''}>
          Search & Compare
        </button>
        <button onClick={() => setActiveTab('leaderboard')} className={activeTab === 'leaderboard' ? 'active' : ''}>
          Top Contributors
        </button>
      </div>

      {activeTab === 'submit' && (
        <div className="card">
          <h2>Share a Price You Found</h2>
          <p className="store-note">Tip: After submitting, you can verify stores to help the community!</p>
          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label>Product Name <span className="required">*</span></label>
              <input 
                type="text" 
                value={productName} 
                onChange={(e) => setProductName(e.target.value)}
                placeholder="e.g., 1kg Basmati Rice, 2.5L Cooking Oil"
                required
              />
            </div>

            <div className="form-group">
              <label>Price (PKR) <span className="required">*</span></label>
              <input 
                type="number" 
                value={price} 
                onChange={(e) => setPrice(e.target.value)}
                placeholder="e.g., 350"
                required
              />
            </div>

            <div className="form-group">
              <label>City <span className="required">*</span></label>
              <select value={city} onChange={(e) => setCity(e.target.value)} required>
                <option value="">Select City</option>
                {pakistaniCities.map(c => <option key={c}>{c}</option>)}
              </select>
            </div>

            <div className="form-group">
              <label>Store Name <span className="required">*</span></label>
              <input 
                type="text" 
                value={storeName} 
                onChange={(e) => setStoreName(e.target.value)}
                placeholder="e.g., Imtiaz, Carrefour, Local Kiryana"
                required
              />
            </div>

            <div className="form-group">
              <label>Category</label>
              <select value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">Select Category</option>
                {categories.map(c => <option key={c}>{c}</option>)}
              </select>
            </div>

            <div className="turnstile-wrapper">
              <Turnstile 
                siteKey={process.env.REACT_APP_TURNSTILE_SITE_KEY}
                onSuccess={(token) => setTurnstileToken(token)}
              />
            </div>

            <button type="submit" className="btn-primary" disabled={submitting || !turnstileToken}>
              {submitting ? 'Submitting...' : '✓ Submit Price'}
            </button>
          </form>
        </div>
      )}

      {activeTab === 'search' && (
        <div className="card">
          <h2>Compare Prices Across Pakistan</h2>
          <div className="search-box">
            <input 
              type="text" 
              value={searchTerm} 
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search product... e.g., Rice, Milk, Oil, Chicken"
              onKeyPress={(e) => e.key === 'Enter' && handleSearch()}
            />
            <button onClick={handleSearch} className="btn-primary" style={{ width: 'auto' }}>
              Search
            </button>
          </div>

          {Object.keys(searchResults).length > 0 ? (
            <div className="results">
              {Object.entries(searchResults).map(([city, products]) => (
                <div key={city} className="city-group">
                  <h3>{city}</h3>
                  {products.map(product => {
                    const trustInfo = getTrustInfo(product.store_name, city, product.trustScore);
                    const key = `${product.store_name}|${city}`;
                    const alreadyVerified = userVerifications[key];
                    
                    return (
                      <div key={product.id} className={`price-card ${trustInfo.level}`}>
                        <div className="price-card-header">
                          <span className={`trust-badge level-${trustInfo.level}`}>
                            {trustInfo.badge} ({product.trustScore} verifications)
                          </span>
                        </div>
                        <div className="product-name">{product.product_name}</div>
                        <div className="price">Rs. {product.price}</div>
                        <div className="store">{product.store_name}</div>
                        <div className="meta">
                          <span>✓ Submitted by {product.user_id?.slice(-6)}</span>
                          <span>{new Date(product.created_at).toLocaleDateString()}</span>
                        </div>
                        <div className="action-buttons">
                          {!alreadyVerified && (
                            <button 
                              onClick={() => verifyStore(product.store_name, city, product.id)}
                              className="verify-btn"
                            >
                              I bought here - Confirm
                            </button>
                          )}
                          <button 
                            onClick={() => reportPrice(product.id, product.store_name)}
                            className="report-btn"
                          >
                            Report fake price
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          ) : searchTerm && (
            <div style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>
              <p>No prices found for "{searchTerm}"</p>
              <p style={{ fontSize: '0.8rem', marginTop: '8px' }}>
                Be the first to submit a price for this product!
              </p>
            </div>
          )}
        </div>
      )}

      {activeTab === 'leaderboard' && (
        <div className="card">
          <h2>Top Contributors</h2>
          <p style={{ color: '#64748b', marginBottom: '24px', fontSize: '0.85rem' }}>
            These shoppers help everyone save money by sharing real prices
          </p>
          <div className="leaderboard">
            {leaderboard.length > 0 ? (
              leaderboard.map((user, index) => (
                <div key={user.user_id} className="leaderboard-item">
                  <span className="rank">
                    {index === 0 ? '' : index === 1 ? '' : index === 2 ? '' : `#${index + 1}`}
                  </span>
                  <span className="user">
                    Contributor {user.user_id.slice(-6)}
                  </span>
                  <span className="score">{user.count} price{user.count !== 1 ? 's' : ''}</span>
                </div>
              ))
            ) : (
              <div style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>
                <p>No contributions yet</p>
                <p style={{ fontSize: '0.8rem', marginTop: '8px' }}>
                  Submit a price to appear on the leaderboard!
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default App;