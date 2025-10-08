 /* ------------------- Configuration ------------------- */
    const API_KEY = '1b546855f9d49e11d32789e8d7819d30'; // <-- replace with your API key for demo. Do NOT commit to public repos.
    const CACHE_TTL = 10 * 60 * 1000; // 10 minutes in ms

    /* ------------------- Helper utilities ------------------- */
    const qs = (sel, ctx = document) => ctx.querySelector(sel);
    const qsa = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];

    const el = {
      status: qs('#status'),
      searchForm: qs('#searchForm'),
      q: qs('#q'),
      searchBtn: qs('#searchBtn'),
      geoBtn: qs('#geoBtn'),
      currentCard: qs('#current'),
      icon: qs('#icon'),
      temp: qs('#temp'),
      desc: qs('#desc'),
      city: qs('#city'),
      localTime: qs('#localTime'),
      feels: qs('#feels'),
      humidity: qs('#humidity'),
      wind: qs('#wind'),
      wId: qs('#wId'),
      forecastCard: qs('#forecastCard'),
      forecast: qs('#forecast'),
      cBtn: qs('#cBtn'),
      fBtn: qs('#fBtn'),
    };

    let unit = 'metric'; // default Celsius
    let debounceTimer = null;

    /* Accessibility: move focus to results when available */
    function focusResults(){
      el.currentCard.focus?.();
    }

    /* Show status messages to user */
    function setStatus(message, isError = false){
      el.status.textContent = message;
      el.status.style.color = isError ? '#f3efefff' : '';
    }

    /* Local caching: store by key "weather::{query}::{unit}" */
    function cacheKeyFor(query){
      return `weather::${query.toLowerCase()}::${unit}`;
    }

    function saveCache(query, data){
      try{
        const key = cacheKeyFor(query);
        const payload = {ts: Date.now(), data};
        localStorage.setItem(key, JSON.stringify(payload));
      }catch(e){ /* ignore storage errors */ }
    }

    function readCache(query){
      try{
        const key = cacheKeyFor(query);
        const raw = localStorage.getItem(key);
        if(!raw) return null;
        const parsed = JSON.parse(raw);
        if((Date.now() - parsed.ts) < CACHE_TTL) return parsed.data;
        localStorage.removeItem(key);
        return null;
      }catch(e){return null}
    }

    /* Build icon URL */
    function iconUrl(icon){
      return icon ? `https://openweathermap.org/img/wn/${icon}@2x.png` : '';
    }

    /* Format local time using timezone offset (seconds) from API */
    function formatLocalTime(timezoneSec){
      // Get current UTC ms, then add target timezone offset
      const utcMs = Date.now() + (new Date()).getTimezoneOffset() * 60000;
      const targetMs = utcMs + timezoneSec * 1000;
      const d = new Date(targetMs);
      // Use Intl but treat the date as in UTC to avoid double-shifting
      return new Intl.DateTimeFormat(undefined, {weekday:'short', hour:'numeric', minute:'numeric'}).format(new Date(targetMs));
    }

    /* Safe fetch wrapper with error handling */
    async function safeFetch(url){
      try{
        const resp = await fetch(url);
        if(!resp.ok){
          const txt = await resp.text();
          throw new Error(`API ${resp.status}: ${resp.statusText} ${txt}`);
        }
        return await resp.json();
      }catch(err){
        throw err;
      }
    }

    /* Populate current weather card */
    function showCurrent(data){
      el.currentCard.hidden = false;
      const name = `${data.name}, ${data.sys && data.sys.country ? data.sys.country : ''}`;
      el.city.textContent = name;
      el.temp.textContent = Math.round(data.main.temp) + `°${unit === 'metric' ? 'C' : 'F'}`;
      el.desc.textContent = `${data.weather[0].description}`;
      el.icon.src = iconUrl(data.weather[0].icon);
      el.icon.alt = data.weather[0].description;
      el.feels.textContent = `${Math.round(data.main.feels_like)}°`;
      el.humidity.textContent = data.main.humidity;
      el.wind.textContent = (data.wind && data.wind.speed != null) ? data.wind.speed : '—';
      el.wId.textContent = data.weather[0].id;
      el.localTime.textContent = formatLocalTime(data.timezone || 0);

      // Show forecast card if we have forecast data attached
      if(data._forecast){
        renderForecast(data._forecast);
      } else {
        el.forecastCard.hidden = true;
      }

      focusResults();
    }

    /* Render aggregated daily forecast (simple strategy) */
    function renderForecast(forecastData){
      el.forecastCard.hidden = false;
      el.forecast.innerHTML = '';

      // Group forecast items by date string
      const groups = {};
      forecastData.list.forEach(item => {
        const dt = new Date(item.dt * 1000);
        const day = dt.toISOString().slice(0,10);
        groups[day] = groups[day] || [];
        groups[day].push(item);
      });

      // take next 5 days (skipping today if less entries)
      const days = Object.keys(groups).slice(0,6); // sometimes includes today

      // transform into summary cards
      const cards = [];
      for(let d of days){
        const items = groups[d];
        if(!items || items.length === 0) continue;
        let min = Infinity, max = -Infinity, icon = items[0].weather[0].icon, desc = items[0].weather[0].description;
        items.forEach(it => {
          min = Math.min(min, it.main.temp_min);
          max = Math.max(max, it.main.temp_max);
        });
        // choose icon near midday if possible
        const midday = items.find(i => new Date(i.dt*1000).getHours() === 12) || items[Math.floor(items.length/2)];
        if(midday){ icon = midday.weather[0].icon; desc = midday.weather[0].description; }

        cards.push({date:d,min,max,icon,desc});
        if(cards.length >= 5) break;
      }

      cards.forEach(c => {
        const node = document.createElement('div');
        node.className = 'day';
        const d = new Date(c.date + 'T00:00:00');
        node.innerHTML = `<div class="meta">${d.toLocaleDateString(undefined,{weekday:'short'})}</div>
          <img src="${iconUrl(c.icon)}" alt="${c.desc}" style="width:64px;height:64px;"/>
          <div class="hi">${Math.round(c.max)}°</div>
          <div class="meta">${Math.round(c.min)}°</div>`;
        el.forecast.appendChild(node);
      });
    }

    /* Fetch weather by city name (with caching) */
    async function getWeatherByCity(q){
      if(!q) return setStatus('Please enter a city.', true);
      setStatus('Loading...');

      const cached = readCache(q);
      if(cached){
        setStatus('Loaded from cache.');
        showCurrent(cached);
        return;
      }

      try{
        const url = `https://api.openweathermap.org/data/2.5/weather?q=${encodeURIComponent(q)}&appid=${API_KEY}&units=${unit}`;
        const data = await safeFetch(url);

        // fetch forecast in parallel but non-blocking for main display
        const forecastUrl = `https://api.openweathermap.org/data/2.5/forecast?q=${encodeURIComponent(q)}&appid=${API_KEY}&units=${unit}`;
        const forecastPromise = safeFetch(forecastUrl).catch(e => null);

        const forecast = await forecastPromise;
        if(forecast) data._forecast = forecast;

        saveCache(q, data);
        setStatus('');
        showCurrent(data);
      }catch(err){
        const msg = parseFetchError(err);
        setStatus(msg, true);
      }
    }

    /* Fetch weather by coordinates */
    async function getWeatherByCoords(lat, lon){
      setStatus('Loading...');
      const cacheKey = `coords:${lat.toFixed(2)},${lon.toFixed(2)}`;
      const cached = readCache(cacheKey);
      if(cached){ showCurrent(cached); setStatus('Loaded from cache.'); return; }

      try{
        const url = `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&appid=${API_KEY}&units=${unit}`;
        const data = await safeFetch(url);

        // in free plan we can also fetch forecast by coords via reverse lookup (use same lat/lon)
        const fUrl = `https://api.openweathermap.org/data/2.5/forecast?lat=${lat}&lon=${lon}&appid=${API_KEY}&units=${unit}`;
        const forecast = await safeFetch(fUrl).catch(_=>null);
        if(forecast) data._forecast = forecast;

        saveCache(cacheKey, data);
        setStatus('');
        showCurrent(data);
      }catch(err){
        setStatus(parseFetchError(err), true);
      }
    }

    /* Parse fetch error into user-friendly message */
    function parseFetchError(err){
      if(!err) return 'Unknown error';
      const msg = err.message || String(err);
      if(msg.includes('404')) return 'City not found. Please check spelling.';
      if(msg.includes('401')) return 'Invalid API key. Replace YOUR_API_KEY with your OpenWeatherMap key.';
      if(msg.includes('429')) return 'API rate limit reached. Please wait a while.';
      if(msg.includes('Failed to fetch')) return 'Network error. Check your connection.';
      return 'Error: ' + msg;
    }

    /* ------------------- Event handlers ------------------- */
    el.searchForm.addEventListener('submit', e => {
      e.preventDefault();
      const q = el.q.value.trim();
      if(!q) return setStatus('Please enter a city name.', true);
      getWeatherByCity(q);
    });

    // Trigger search on Enter key even outside form submit (for accessibility)
    el.q.addEventListener('keydown', e => {
      if(e.key === 'Enter') return; // form handles it
      // debounce suggestions / auto-search on pause
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        const q = el.q.value.trim();
        if(q.length >= 2) getWeatherByCity(q);
      }, 600);
    });

    el.geoBtn.addEventListener('click', async () => {
      if(!navigator.geolocation){ setStatus('Geolocation is not supported in this browser.', true); return; }
      setStatus('Requesting location...');
      navigator.geolocation.getCurrentPosition(pos => {
        getWeatherByCoords(pos.coords.latitude, pos.coords.longitude);
      }, err => {
        if(err.code === 1) setStatus('Geolocation permission denied.', true);
        else setStatus('Unable to retrieve location.', true);
      }, {maximumAge:60000, timeout:10000});
    });

    // Units toggle
    function setUnit(u){
      unit = u;
      el.cBtn.classList.toggle('active', u === 'metric');
      el.fBtn.classList.toggle('active', u === 'imperial');
      el.cBtn.setAttribute('aria-selected', u === 'metric');
      el.fBtn.setAttribute('aria-selected', u === 'imperial');

      // If we have current displayed city, re-fetch using new units (but prefer cache key for unit)
      const currentCity = el.city.textContent.split(',')[0];
      if(currentCity && currentCity !== 'City'){
        // try cached version for new unit first
        const cached = readCache(currentCity);
        if(cached && cached.main){
          // but cached was stored under previous unit — we should re-fetch to change unit
          // Instead of forcing network each time, try to fetch and update UI quickly
          getWeatherByCity(currentCity);
        }
      }
    }

    el.cBtn.addEventListener('click', () => setUnit('metric'));
    el.fBtn.addEventListener('click', () => setUnit('imperial'));

    /* Initial focus and keyboard friendliness */
    el.q.focus();

    /* Helpful notes if API key not changed */
    if(API_KEY === 'YOUR_API_KEY'){
      setStatus('Demo mode: replace YOUR_API_KEY with your OpenWeatherMap API key for live data.');
    }

    /* Graceful degradation: inform user when fetch unavailable */
    window.addEventListener('offline', () => setStatus('You appear to be offline.', true));
    window.addEventListener('online', () => setStatus('Back online.'));