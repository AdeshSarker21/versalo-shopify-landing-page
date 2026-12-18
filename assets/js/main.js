(() => {
  "use strict";

  const form = document.getElementById("signup-form");
  const nameInput = document.getElementById("name");
  const emailInput = document.getElementById("email");
  const nameError = document.getElementById("name-error");
  const emailError = document.getElementById("email-error");
  const submitButton = document.getElementById("signup-submit");
  const submitLabel = submitButton ? submitButton.querySelector(".btn__label") : null;
  const successPanel = document.getElementById("signup-success");
  const successName = document.getElementById("success-name");
  const successEmail = document.getElementById("success-email");
  const resetButton = document.getElementById("signup-reset");

  if (!form || !nameInput || !emailInput || !nameError || !emailError || !submitButton || !successPanel) {
    return;
  }

  const EMAIL_PATTERN =
    /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/;

  const MESSAGES = {
    nameRequired: "Please enter your name.",
    emailRequired: "Please enter your email.",
    emailInvalid: "Enter a valid email, e.g. ada@store.com."
  };

  const PROCESSING_DELAY_MS = 700;

  // idle -> submitting -> success. Only "idle" accepts a new submit, so a
  // double click or a repeated submit event can never fire the lead twice.
  let state = "idle";

  function getErrorMessage(type, value) {
    const trimmed = value.trim();

    if (type === "name") {
      return trimmed ? "" : MESSAGES.nameRequired;
    }

    if (!trimmed) {
      return MESSAGES.emailRequired;
    }

    return EMAIL_PATTERN.test(trimmed) ? "" : MESSAGES.emailInvalid;
  }

  function renderField(input, errorElement, message) {
    if (message) {
      errorElement.textContent = message;
      errorElement.hidden = false;
      input.setAttribute("aria-invalid", "true");
      input.classList.add("is-invalid");
      return;
    }

    errorElement.textContent = "";
    errorElement.hidden = true;
    input.removeAttribute("aria-invalid");
    input.classList.remove("is-invalid");
  }

  function validateName() {
    const message = getErrorMessage("name", nameInput.value);
    renderField(nameInput, nameError, message);
    return !message;
  }

  function validateEmail() {
    const message = getErrorMessage("email", emailInput.value);
    renderField(emailInput, emailError, message);
    return !message;
  }

  function setSubmitting(isSubmitting) {
    submitButton.disabled = isSubmitting;
    submitButton.classList.toggle("is-loading", isSubmitting);
    form.setAttribute("aria-busy", String(isSubmitting));

    if (submitLabel) {
      submitLabel.textContent = isSubmitting ? "Setting things up…" : "Start with Starter";
    }
  }

  function completeSignup(name, email) {
    state = "success";

    setSubmitting(false);
    form.hidden = true;

    if (successName) {
      successName.textContent = name;
    }
    if (successEmail) {
      successEmail.textContent = email;
    }

    successPanel.hidden = false;
    successPanel.focus();

    // Initialise defensively, then record exactly one lead for this signup.
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({event: "generate_lead", plan: "starter"});
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();

    if (state !== "idle") {
      return;
    }

    const nameValid = validateName();
    const emailValid = validateEmail();

    if (!nameValid || !emailValid) {
      (nameValid ? emailInput : nameInput).focus();
      return;
    }

    const name = nameInput.value.trim();
    const email = emailInput.value.trim();

    state = "submitting";
    setSubmitting(true);

    window.setTimeout(() => {
      if (state !== "submitting") {
        return;
      }
      completeSignup(name, email);
    }, PROCESSING_DELAY_MS);
  });

  nameInput.addEventListener("input", () => {
    if (state === "idle" && nameInput.getAttribute("aria-invalid") === "true") {
      validateName();
    }
  });

  emailInput.addEventListener("input", () => {
    if (state === "idle" && emailInput.getAttribute("aria-invalid") === "true") {
      validateEmail();
    }
  });

  if (resetButton) {
    resetButton.addEventListener("click", () => {
      if (state !== "success") {
        return;
      }

      state = "idle";
      form.reset();
      renderField(nameInput, nameError, "");
      renderField(emailInput, emailError, "");
      form.setAttribute("aria-busy", "false");
      successPanel.hidden = true;
      form.hidden = false;
      nameInput.focus();
    });
  }
})();
