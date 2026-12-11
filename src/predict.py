import numpy as np
import pandas as pd


def predict_accessibility(
    pipeline, county: str, lat: float, lon: float, population: float
) -> dict:
  """Predicts healthcare accessibility tier and class probabilities for one location."""
  input_df = pd.DataFrame([{
      "lat": float(lat),
      "lon": float(lon),
      "log_population": float(np.log1p(max(float(population), 0.0))),
      "county": str(county),
  }])

  predicted_class = str(pipeline.predict(input_df)[0])
  probabilities = pipeline.predict_proba(input_df)[0]
  class_names = pipeline.named_steps["clf"].classes_

  prob_dict = {
      str(cls): round(float(prob) * 100, 1)
      for cls, prob in zip(class_names, probabilities)
  }

  return {
      "tier": predicted_class,
      "probabilities": prob_dict,
  }