// ── State ──
let abortController = null;
let agentRunning = false;

// ── Tool Definitions (Claude tool_use schema) ──
const TOOLS = [
  {
    name: 'update_progress',
    description: 'Update the user on current progress and what mission step you are working on. Call this before starting each major step.',
    input_schema: {
      type: 'object',
      properties: {
        mission: {
          type: 'string',
          enum: ['research', 'representatives', 'email', 'social', 'petition'],
          description: 'Which mission step'
        },
        status: {
          type: 'string',
          enum: ['starting', 'in_progress', 'complete'],
          description: 'Status of this mission step'
        },
        detail: {
          type: 'string',
          description: 'Brief status message to show the user'
        }
      },
      required: ['mission', 'status', 'detail']
    }
  },
  {
    name: 'research_cause',
    description: 'Research the cause thoroughly. Analyze the issue, identify key stakeholders, relevant legislation, and build talking points. Return your research findings as structured text.',
    input_schema: {
      type: 'object',
      properties: {
        summary: {
          type: 'string',
          description: 'A comprehensive summary of the issue including key facts'
        },
        talking_points: {
          type: 'array',
          items: { type: 'string' },
          description: 'Key talking points for advocacy'
        },
        relevant_legislation: {
          type: 'string',
          description: 'Any relevant legislation, bills, or policies'
        },
        stakeholders: {
          type: 'string',
          description: 'Key stakeholders and decision makers'
        }
      },
      required: ['summary', 'talking_points']
    }
  },
  {
    name: 'lookup_representatives',
    description: 'Look up elected officials (federal, state, local) for the user\'s zip code. Returns a list of representatives with their names, titles, and contact info.',
    input_schema: {
      type: 'object',
      properties: {
        zip_code: {
          type: 'string',
          description: 'The 5-digit US zip code'
        }
      },
      required: ['zip_code']
    }
  },
  {
    name: 'send_email',
    description: 'Send a real email to an elected official on behalf of the user. The email will be sent from the app\'s domain with the user\'s name and email in Reply-To.',
    input_schema: {
      type: 'object',
      properties: {
        to_email: {
          type: 'string',
          description: 'Recipient email address'
        },
        to_name: {
          type: 'string',
          description: 'Recipient name'
        },
        subject: {
          type: 'string',
          description: 'Email subject line'
        },
        body: {
          type: 'string',
          description: 'Full email body text'
        }
      },
      required: ['to_email', 'to_name', 'subject', 'body']
    }
  },
  {
    name: 'create_social_post',
    description: 'Create a social media post. Generates a shareable tweet with a direct post link.',
    input_schema: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          description: 'The post text (max 280 chars for Twitter)'
        },
        hashtags: {
          type: 'array',
          items: { type: 'string' },
          description: 'Hashtags without the # symbol'
        }
      },
      required: ['text']
    }
  },
  {
    name: 'create_petition',
    description: 'Create a shareable petition page with a title, narrative, specific demands, and target.',
    input_schema: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
          description: 'Petition title'
        },
        body: {
          type: 'string',
          description: 'Petition narrative/body text'
        },
        demands: {
          type: 'array',
          items: { type: 'string' },
          description: 'Specific demands or asks'
        },
        target: {
          type: 'string',
          description: 'Who the petition is addressed to'
        }
      },
      required: ['title', 'body', 'demands', 'target']
    }
  }
];

// ── System Prompt Builder ──
function buildSystemPrompt(cause, name, email, zip, missions) {
  return `You are an AI activism agent. You take REAL actions on behalf of the user to advance their cause. You have tools that send actual emails, create real shareable content, and more.

USER INFO:
- Name: ${name}
- Email: ${email}
- Zip Code: ${zip}

THEIR CAUSE:
${cause}

YOUR MISSION SEQUENCE:
${missions.includes('research') ? '1. RESEARCH: Call update_progress(mission="research", status="starting"), then use research_cause to analyze the issue deeply. Find talking points, relevant legislation, and key stakeholders.' : ''}
${missions.includes('representatives') ? '2. FIND REPS: Call update_progress(mission="representatives", status="starting"), then call lookup_representatives with the zip code to find their elected officials.' : ''}
${missions.includes('email') ? '3. SEND EMAILS: Call update_progress(mission="email", status="starting"), then for each representative that has an email, compose a personalized, compelling letter about the cause and call send_email. Each email should be respectful, specific, and reference real policy issues. Write different emails for different officials.' : ''}
${missions.includes('social') ? '4. SOCIAL MEDIA: Call update_progress(mission="social", status="starting"), then create 2-3 social media posts using create_social_post. Make them concise, impactful, and include relevant hashtags.' : ''}
${missions.includes('petition') ? '5. PETITION: Call update_progress(mission="petition", status="starting"), then use create_petition to create a petition with a compelling title, narrative, specific demands, and a target official.' : ''}

After each major step, call update_progress with status="complete" for that mission.

GUIDELINES:
- Be specific and factual. Reference real legislation, statistics, and policy issues when possible.
- Emails must be respectful and professional, suitable for sending to elected officials.
- Social posts should be powerful and shareable.
- The petition should have a clear narrative arc and specific demands.
- Always call update_progress before and after each mission step.
- When all missions are done, provide a brief final summary of everything accomplished.`;
}

// ── Tool Executors ──
async function executeTool(toolName, toolInput, userContext) {
  switch (toolName) {
    case 'update_progress':
      return executeUpdateProgress(toolInput);
    case 'research_cause':
      return executeResearch(toolInput);
    case 'lookup_representatives':
      return await executeLookupReps(toolInput);
    case 'send_email':
      return await executeSendEmail(toolInput, userContext);
    case 'create_social_post':
      return executeCreateSocialPost(toolInput);
    case 'create_petition':
      return executeCreatePetition(toolInput);
    default:
      return { error: `Unknown tool: ${toolName}` };
  }
}

function executeUpdateProgress({ mission, status, detail }) {
  const tracker = document.getElementById('mission-tracker');
  const steps = tracker.querySelectorAll('.mission-step');
  steps.forEach(step => {
    if (step.dataset.mission === mission) {
      step.className = 'mission-step';
      if (status === 'starting' || status === 'in_progress') {
        step.classList.add('active');
      } else if (status === 'complete') {
        step.classList.add('complete');
      }
    }
  });

  document.getElementById('status-text').textContent = detail;

  if (status === 'starting') {
    addStatusCard(detail);
  }

  return { acknowledged: true };
}

function executeResearch({ summary, talking_points, relevant_legislation, stakeholders }) {
  const output = document.getElementById('agent-output');
  const card = document.createElement('div');
  card.className = 'output-card';

  let tpHtml = talking_points.map(tp => `<li>${escapeHtml(tp)}</li>`).join('');

  card.innerHTML = `
    <div class="card-header">
      <span class="icon">&#x1F50D;</span> Research Findings
      <span class="badge badge-ready">Complete</span>
    </div>
    <div class="card-body">
      <p>${escapeHtml(summary)}</p>
      ${relevant_legislation ? `<p><strong>Relevant Legislation:</strong> ${escapeHtml(relevant_legislation)}</p>` : ''}
      ${stakeholders ? `<p><strong>Key Stakeholders:</strong> ${escapeHtml(stakeholders)}</p>` : ''}
      <p><strong>Talking Points:</strong></p>
      <ul class="demands-list">${tpHtml}</ul>
    </div>
  `;
  output.appendChild(card);
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  return { status: 'Research complete. Findings stored for use in emails and social posts.' };
}

async function executeLookupReps({ zip_code }) {
  try {
    const resp = await fetch(`/api/lookup-reps?zip=${encodeURIComponent(zip_code)}`);
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      // Fall back to mock data for demo
      return renderAndReturnMockReps(zip_code);
    }
    const data = await resp.json();
    if (!data.officials || data.officials.length === 0) {
      return renderAndReturnMockReps(zip_code);
    }
    renderRepsCard(data.officials);
    return { officials: data.officials };
  } catch (e) {
    // API not available (e.g. no env vars set), use mock data
    return renderAndReturnMockReps(zip_code);
  }
}

function renderAndReturnMockReps(zip) {
  const mockOfficials = [
    { name: 'Your U.S. Senator', title: 'U.S. Senator', party: 'Contact via senate.gov', email: null, phone: '(202) 224-3121' },
    { name: 'Your U.S. Senator', title: 'U.S. Senator', party: 'Contact via senate.gov', email: null, phone: '(202) 224-3121' },
    { name: 'Your U.S. Representative', title: 'U.S. Representative', party: `District for ${zip}`, email: null, phone: '(202) 225-3121' },
  ];
  renderRepsCard(mockOfficials);
  addStatusCard('Note: Representative lookup API not configured. Using placeholder data. Set up Google Civic API key in Vercel env vars for real data.');
  return {
    officials: mockOfficials,
    note: 'Placeholder data - configure GOOGLE_CIVIC_API_KEY for real representative lookup. The agent should still draft emails addressed to generic titles like "Dear Senator" or "Dear Representative".'
  };
}

function renderRepsCard(officials) {
  const output = document.getElementById('agent-output');
  const card = document.createElement('div');
  card.className = 'output-card';

  let repsHtml = officials.map(o => `
    <div class="rep-item">
      <div class="rep-name">${escapeHtml(o.name)}</div>
      <div class="rep-title">${escapeHtml(o.title)}</div>
      <div class="rep-party">${escapeHtml(o.party || '')}</div>
      ${o.email ? `<div style="font-size:0.75rem;color:#f97316;margin-top:0.2rem">${escapeHtml(o.email)}</div>` : ''}
      ${o.phone ? `<div style="font-size:0.75rem;color:#737373;margin-top:0.1rem">${escapeHtml(o.phone)}</div>` : ''}
    </div>
  `).join('');

  card.innerHTML = `
    <div class="card-header">
      <span class="icon">&#x1F3DB;</span> Representatives Found
      <span class="badge badge-ready">${officials.length}</span>
    </div>
    <div class="card-body">
      <div class="rep-grid">${repsHtml}</div>
    </div>
  `;
  output.appendChild(card);
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function executeSendEmail({ to_email, to_name, subject, body }, userContext) {
  const output = document.getElementById('agent-output');
  const card = document.createElement('div');
  card.className = 'output-card';

  let badge, sendResult;

  try {
    const resp = await fetch('/api/send-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to_email,
        to_name,
        subject,
        body,
        from_name: userContext.name,
        from_email: userContext.email
      })
    });

    if (resp.ok) {
      badge = '<span class="badge badge-sent">Sent</span>';
      sendResult = { success: true, message: `Email sent to ${to_name}` };
    } else {
      badge = '<span class="badge badge-ready">Draft</span>';
      sendResult = { success: false, message: 'Email API not configured. Draft saved for the user to send manually.' };
    }
  } catch (e) {
    badge = '<span class="badge badge-ready">Draft</span>';
    sendResult = { success: false, message: 'Email API not available. Draft saved for the user to send manually.' };
  }

  // Build mailto fallback link
  const mailtoLink = `mailto:${encodeURIComponent(to_email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  card.innerHTML = `
    <div class="card-header">
      <span class="icon">&#x2709;</span> Email to ${escapeHtml(to_name)}
      ${badge}
    </div>
    <div class="card-body">
      <p><strong>To:</strong> ${escapeHtml(to_name)} ${to_email ? '&lt;' + escapeHtml(to_email) + '&gt;' : ''}</p>
      <p><strong>Subject:</strong> ${escapeHtml(subject)}</p>
      <div class="email-preview">${escapeHtml(body)}</div>
      <div class="social-actions">
        <a href="${mailtoLink}" target="_blank" class="social-btn copy-btn">Open in Email Client</a>
        <button class="social-btn copy-btn" onclick="copyText(this, ${escapeAttr(JSON.stringify(body))})">Copy Text</button>
      </div>
    </div>
  `;
  output.appendChild(card);
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  return sendResult;
}

function executeCreateSocialPost({ text, hashtags }) {
  const output = document.getElementById('agent-output');
  const card = document.createElement('div');
  card.className = 'output-card';

  let fullText = text;
  if (hashtags && hashtags.length > 0) {
    fullText += '\n\n' + hashtags.map(h => `#${h}`).join(' ');
  }

  const tweetUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(fullText)}`;

  card.innerHTML = `
    <div class="card-header">
      <span class="icon">&#x1F4E2;</span> Social Media Post
      <span class="badge badge-ready">Ready</span>
    </div>
    <div class="card-body">
      <div class="content-preview">${escapeHtml(fullText)}</div>
      <div class="social-actions">
        <a href="${tweetUrl}" target="_blank" class="social-btn twitter">Post on X</a>
        <button class="social-btn copy-btn" onclick="copyText(this, ${escapeAttr(JSON.stringify(fullText))})">Copy</button>
      </div>
    </div>
  `;
  output.appendChild(card);
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  return { share_url: tweetUrl, platform: 'twitter' };
}

function executeCreatePetition({ title, body, demands, target }) {
  const output = document.getElementById('agent-output');
  const card = document.createElement('div');
  card.className = 'output-card';

  // Encode petition data in URL
  const petitionData = { title, body, demands, target, created: new Date().toISOString() };
  const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(petitionData))));
  const petitionUrl = `${window.location.origin}/petition.html?d=${encoded}`;

  // Also save to localStorage
  const petitionId = Date.now().toString(36);
  localStorage.setItem(`petition_${petitionId}`, JSON.stringify(petitionData));

  let demandsHtml = demands.map(d => `<li>${escapeHtml(d)}</li>`).join('');

  card.innerHTML = `
    <div class="card-header">
      <span class="icon">&#x270D;</span> Petition Created
      <span class="badge badge-ready">Live</span>
    </div>
    <div class="card-body">
      <p><strong>${escapeHtml(title)}</strong></p>
      <p>Addressed to: ${escapeHtml(target)}</p>
      <div class="content-preview">${escapeHtml(body)}</div>
      <p style="margin-top:0.5rem"><strong>Demands:</strong></p>
      <ul class="demands-list">${demandsHtml}</ul>
      <div class="social-actions" style="margin-top:0.75rem">
        <a href="${petitionUrl}" target="_blank" class="petition-link">View Petition</a>
        <button class="social-btn copy-btn" onclick="copyText(this, '${petitionUrl}')">Copy Link</button>
      </div>
    </div>
  `;
  output.appendChild(card);
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  return { petition_url: petitionUrl, petition_id: petitionId };
}

// ── Agent Loop ──
async function runAgentLoop(apiKey, systemPrompt, userMessage, userContext) {
  const messages = [{ role: 'user', content: userMessage }];
  abortController = new AbortController();
  agentRunning = true;

  try {
    while (agentRunning) {
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true'
        },
        body: JSON.stringify({
          model: 'claude-sonnet-4-20250514',
          max_tokens: 4096,
          system: systemPrompt,
          tools: TOOLS,
          messages: messages
        }),
        signal: abortController.signal
      });

      if (!response.ok) {
        const err = await response.json().catch(() => ({ error: { message: response.statusText } }));
        throw new Error(err.error?.message || `API error: ${response.status}`);
      }

      const data = await response.json();

      // Append assistant message to conversation
      messages.push({ role: 'assistant', content: data.content });

      // Process content blocks
      const toolResults = [];
      for (const block of data.content) {
        if (block.type === 'text' && block.text.trim()) {
          addStatusCard(block.text);
        } else if (block.type === 'tool_use') {
          const result = await executeTool(block.name, block.input, userContext);
          toolResults.push({
            type: 'tool_result',
            tool_use_id: block.id,
            content: JSON.stringify(result)
          });
        }
      }

      // If no tool calls, agent is done
      if (data.stop_reason === 'end_turn' || toolResults.length === 0) {
        break;
      }

      // Send tool results back
      messages.push({ role: 'user', content: toolResults });
    }
  } catch (e) {
    if (e.name === 'AbortError') {
      addStatusCard('Agent stopped by user.');
    } else {
      addErrorCard(e.message);
    }
  }

  agentRunning = false;
  document.querySelector('.pulse').classList.add('stopped');
  document.getElementById('status-text').textContent = 'Agent complete';
  document.getElementById('stop-btn').classList.add('hidden');
  document.getElementById('restart-btn').classList.remove('hidden');
}

// ── UI Helpers ──
function addStatusCard(text) {
  const output = document.getElementById('agent-output');
  const card = document.createElement('div');
  card.className = 'output-card status-card';
  card.innerHTML = `<div class="card-body">${escapeHtml(text)}</div>`;
  output.appendChild(card);
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function addErrorCard(message) {
  const output = document.getElementById('agent-output');
  const card = document.createElement('div');
  card.className = 'output-card error-card';
  card.innerHTML = `
    <div class="card-header">
      <span class="icon">&#x26A0;</span> Error
    </div>
    <div class="card-body">${escapeHtml(message)}</div>
  `;
  output.appendChild(card);
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function escapeAttr(str) {
  return str.replace(/'/g, "\\'").replace(/"/g, '&quot;');
}

function copyText(btn, text) {
  navigator.clipboard.writeText(text).then(() => {
    const orig = btn.textContent;
    btn.textContent = 'Copied!';
    setTimeout(() => btn.textContent = orig, 1500);
  });
}

// ── Main Actions ──
function deployAgent() {
  const apiKey = document.getElementById('api-key').value.trim();
  const cause = document.getElementById('cause-input').value.trim();
  const name = document.getElementById('user-name').value.trim();
  const email = document.getElementById('user-email').value.trim();
  const zip = document.getElementById('zip-code').value.trim();

  if (!apiKey) return alert('Please enter your Claude API key.');
  if (!cause) return alert('Please describe your cause.');
  if (!name) return alert('Please enter your name.');
  if (!email) return alert('Please enter your email.');
  if (!zip) return alert('Please enter your zip code.');

  // Save API key locally
  localStorage.setItem('activism_api_key', apiKey);

  // Get selected missions
  const missions = [];
  document.querySelectorAll('.checkbox-group input:checked').forEach(cb => {
    missions.push(cb.value);
  });
  if (missions.length === 0) return alert('Please select at least one mission.');

  // Switch to workspace view
  document.getElementById('setup-panel').classList.add('hidden');
  document.getElementById('agent-workspace').classList.remove('hidden');

  // Render mission tracker
  renderMissionTracker(missions);

  // Build prompts
  const systemPrompt = buildSystemPrompt(cause, name, email, zip, missions);
  const userMessage = `My cause: ${cause}\n\nPlease begin executing all activism missions now. Take real actions.`;
  const userContext = { name, email, zip };

  // Go
  runAgentLoop(apiKey, systemPrompt, userMessage, userContext);
}

function renderMissionTracker(missions) {
  const tracker = document.getElementById('mission-tracker');
  const labels = {
    research: 'Research',
    representatives: 'Find Reps',
    email: 'Emails',
    social: 'Social',
    petition: 'Petition'
  };

  tracker.innerHTML = missions.map(m => `
    <div class="mission-step" data-mission="${m}">
      <div class="step-label">${labels[m]}</div>
      <div class="step-bar"></div>
    </div>
  `).join('');
}

function stopAgent() {
  agentRunning = false;
  if (abortController) abortController.abort();
}

function restart() {
  document.getElementById('setup-panel').classList.remove('hidden');
  document.getElementById('agent-workspace').classList.add('hidden');
  document.getElementById('agent-output').innerHTML = '';
  document.getElementById('mission-tracker').innerHTML = '';
  document.getElementById('stop-btn').classList.remove('hidden');
  document.getElementById('restart-btn').classList.add('hidden');
  document.querySelector('.pulse').classList.remove('stopped');
}

// ── Init ──
(function init() {
  const savedKey = localStorage.getItem('activism_api_key');
  if (savedKey) {
    document.getElementById('api-key').value = savedKey;
  }
})();
